'use strict';
/**
 * easy_exit.js - Bier Comfort's easy exit, driver seat only.
 *
 * Nathan's way (0.5.3): he never presses START-STOP to get out; he stops, opens the door and the car switches itself
 * off. Getting back in, he touches the brake and only then presses the button. So:
 *  - The driver's door opens after a drive (the car in READY now or less than a minute ago) -> the seat goes back a set
 *    distance. Opening the door to get in does nothing.
 *  - The brake pedal touched, or the car started (drive readiness set up again) -> it goes back to where it was.
 *  - A door opening or a return that cannot run at once (the seat module not checked yet, another move, the car not yet
 *    known to stand still) waits a few seconds for it instead of being lost (0.5.2 lost it: it only worked after
 *    START-STOP had switched the car off first).
 *  - Where the seat was is saved, so a restart of the head unit while the car is parked does not leave the seat back.
 *  - Only while the car stands still, with the forward / back motor usable; nothing when the seat is already that far
 *    back or another seat move runs. Moved by hand in between (more than 15 counts): it stays as the driver set it.
 *  - 0.5.4: the brake comes from the DSC (brake_dsc.js, fed in as 0 / 1) where it answers; this car never sent
 *    statusBrakingDriver. Not known yet when the seat goes back: the first reading after it must be released.
 *  - The brake (statusBrakingDriver): 0 or a "not pressed" name is released; any other valid value that differs from the
 *    released one, held for 0.1 s, is a press. A foot already on the brake when the seat went back must come off first.
 */

const COUNTS_PER_CM = 20;           // forward / back motor, about (snorkmitzumi's G26: ~544 counts over the travel)
const MOVED_BY_HAND = 15;
const HOME_SNAP = 20;               // 0.5.5: within this of the last home, the last home is kept (no creeping)
const NEED_RELEASE_MS = 10000;     // 0.5.8: a foot on the brake right after the seat went back is the one already there
const DOOR_KEEP_MS = 8000;          // a door opening waits this long for the seat to be ready
const RETURN_KEEP_MS = 20000;       // a brake / start waits this long
const SAVED_KEEP_MS = 7 * 86400000; // a saved "out" older than a week is forgotten
const BRAKE_WATCH_MS = 120000;      // 0.6.2: the brake is asked for this long after the driver's door last moved
const DRIVING = [8, 10, 12];

/** A valid statusBrakingDriver value (0-2 or a name), or null (3, ..._UNGUELTIG, missing). */
function validBrake(raw) {
    if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 && raw <= 2 ? raw : null;
    if (typeof raw === 'string' && raw.trim() && !/INVALID|UNGUELTIG|UNKNOWN|SIGNAL_UN/i.test(raw)) return raw.trim().toUpperCase();
    return null;
}

/** true pressed, false released, null not known from the value alone. */
function brakingOf(v) {
    if (v === 0) return false;
    if (v === 1 || v === 2) return true;
    if (typeof v !== 'string') return null;
    if (/NICHT|KEINE|NOT|NO_|INACTIVE|PASSIVE|RELEASED|GELOEST|OFF/.test(v)) return false;
    if (/BETAETIGT|BRAK|BREMS|ACTIVE|AKTIV|APPLIED|PRESSED|^ON$/.test(v)) return true;
    return null;
}

class EasyExit {
    /**
     * mover: the driver seat's SeatMover; o.enabled(), o.cm() (distance), o.now(), o.log;
     * o.afterDrive() true while a door opening means getting out; o.prepare() (async) checks the seat module when it is
     * not usable yet; o.store { load() -> saved | null, save(saved | null) }.
     */
    constructor(mover, o) {
        this.mover = mover;
        this.enabled = o.enabled;
        this.cm = o.cm;
        this.now = o.now || Date.now;
        this.log = o.log || { info() {}, warn() {} };
        this.afterDrive = o.afterDrive || (() => true);
        this.prepare = o.prepare || (async () => {});
        this.store = o.store || null;
        this.state = 'idle';
        this.status = '';
        this.doorOpen = null;
        this.doorAt = null;             // when a door opening that waits to be acted on came
        this.home = null;
        this.lastHome = null;           // where the seat came back to last time (0.5.5)
        this.outAt = null;
        this.brakeNow = null;
        this.brakeRest = null;          // the released value
        this.needRelease = false;
        this.needReleaseUntil = 0;
        this.brakeAt = 0;
        this.pressLatch = false;        // 0.5.8: a press seen once counts (the DSC is read every ~0.5-1 s: a tap is one reading)
        this.pressedSince = null;
        this.startedAt = null;          // the car started while the seat was back
        this.wantAt = null;             // a return waiting to be done
        this.wantBy = '';
        this.busy = false;
        this.doorMovedAt = null;        // when the driver's door last opened or closed: the DSC is asked a while after it
        this._restore();
    }

    /** The driver's door: true open, false closed, null unknown. */
    /** eligible: whether this opening counts as getting out (the caller knows; else o.afterDrive() decides). */
    door(open, eligible) {
        if ((open === true || open === false) && open !== this.doorOpen) this.doorMovedAt = this.now();
        if (open === true && this.doorOpen !== true) {
            // 0.5.7 (car log): an opening while the seat is back (getting in again) is not kept for later: it sent the
            // seat back again 6 s after the brake had brought it forward
            const counts = eligible !== undefined ? eligible : this.afterDrive();
            if (counts && this.state === 'idle') this.doorAt = this.now();
            else if (this.state === 'idle') this.status = 'door opened, not after a drive: nothing';
        }
        if (open === true || open === false) this.doorOpen = open;
    }

    /** The car's condition changed (VehicleCondition numbers): started again while the seat is back -> it comes back. */
    condition(next, prev) {
        if (this.state === 'out' && (next === 8 || next === 10) && DRIVING.indexOf(prev) < 0) this.startedAt = this.now();
    }

    /** statusBrakingDriver as the car sends it. */
    brake(raw) {
        const v = validBrake(raw);
        if (v === null) return;                     // no reading is not a release
        this.brakeNow = v; this.brakeAt = this.now();
        const nr = this.needRelease && this.now() < this.needReleaseUntil;
        if (!nr) this.needRelease = false;
        if (this.brakeRest === null) {
            if (brakingOf(v) === true && !nr) { this._press(); return; }
            this.brakeRest = v; this.needRelease = false; this.pressedSince = null;
            return;
        }
        if (v === this.brakeRest) { this.pressedSince = null; return; }
        if (nr || brakingOf(v) === false) { this.brakeRest = v; this.needRelease = false; this.pressedSince = null; return; }
        this._press();
    }

    _press() {
        if (this.pressedSince === null) {
            this.pressedSince = this.now();
            this.pressLatch = true;
            if (this.state === 'out') this.log.info('easy exit: brake pressed (' + this.brakeNow + ')');
        }
    }

    _pressed() { return this.pressLatch; }

    /** The status, also written to the log (0.5.8: the log tells the story of each exit). */
    _say(s) { if (s !== this.status) this.log.info('easy exit: ' + s); this.status = s; }

    /**
     * Whether the brake is wanted now: while the seat is back, for 2 minutes after the driver's door last opened or
     * closed (getting out, and getting back in). 0.6.2 (Nathan: BMW's energy management warning): before, the DSC was
     * asked about four times a second for up to 15 minutes after parking, which kept the car awake. Later than that, a
     * start still brings the seat back. 0.5.8: not while a door opening waits (each reading held the move up).
     */
    wantsBrake() {
        return this.state === 'out' && this.doorMovedAt !== null && this.now() - this.doorMovedAt < BRAKE_WATCH_MS;
    }

    /** For the Exit page: what the brake reads. */
    brakeText() {
        if (this.brakeNow === null) return 'not seen';
        return (this.pressedSince !== null ? 'pressed' : 'released') + ' (' + this.brakeNow + ')';
    }

    /** Every 200-250 ms. */
    async tick() {
        if (this.busy) return;
        this.busy = true;
        try { await this._tick(); } finally { this.busy = false; }
    }

    /** Whether the seat can move now; if not, why (and the seat module is checked when that is what is missing). */
    async _ready() {
        if (!this.mover.usable(0)) {
            await this.prepare();
            if (!this.mover.usable(0)) return this.mover.info && this.mover.info.reason || 'seat not checked';
        }
        if (this.mover.busy()) return 'another seat move runs';
        if (!this.mover.speedOk()) return 'not known to stand still';
        return '';
    }

    async _tick() {
        const t = this.now();
        if (!this.enabled()) { this.doorAt = null; if (this.state !== 'idle') this._idle('switched off'); return; }
        if (this.state === 'idle') {
            if (this.doorAt === null) return;
            const why = await this._ready();
            if (why) {
                if (t - this.doorAt > DOOR_KEEP_MS) { this.doorAt = null; this._say('door opened, seat not moved: ' + why); }
                return;
            }
            this.doorAt = null;
            const pos = await this.mover.positions();
            if (!pos) { this._say('door opened, no seat position'); return; }
            const x = this.mover.info.motors[0];
            const target = Math.max(x.minus + 3, pos[0] - Math.round(this.cm() * COUNTS_PER_CM));
            if (pos[0] - target < 10) { this._say('the seat is already back'); return; }
            // a return that ended a few counts off must not become the new home: each exit would creep a little
            this.home = this.lastHome !== null && Math.abs(pos[0] - this.lastHome) <= HOME_SNAP ? this.lastHome : pos[0];
            this.startedAt = null; this.wantAt = null;
            // the brake as it was when the move started (a reading under 3 s old then)
            const fresh = this.brakeNow !== null && this.now() - this.brakeAt < 3000;
            const before = fresh ? this.brakeNow : null;
            this.state = 'going back';
            this._say('going back for getting out (from ' + pos[0] + ', home ' + this.home + ')');
            const why2 = await this.mover.goTo({ 0: target }, { correct: false, from: pos });
            const after = await this.mover.positions();
            // 0.5.8: stopped on the way (the car switching itself off, say): still back far enough to bring forward
            if (why2 !== 'done' && !(after && this.home - after[0] >= 10)) { this._idle('stopped: ' + why2); return; }
            this.outAt = after ? after[0] : target;
            this.state = 'out';
            // released when the move started: that is its rest; not known or pressed: the next 10 s only a release is
            // learnt (the foot that was already on it), then any press counts
            this.brakeRest = before !== null && brakingOf(before) !== true ? before : null;
            this.needRelease = !(before !== null && brakingOf(before) === false);
            this.needReleaseUntil = this.now() + NEED_RELEASE_MS;
            this.pressedSince = null; this.pressLatch = false;
            this._say((why2 === 'done' ? 'back' : 'partly back (' + why2 + ')') + '; brake or start brings it forward');
            this._save();
            return;
        }
        if (this.state === 'out') {
            if (this.wantAt === null && (this._pressed() || this.startedAt !== null)) {
                this.wantAt = t; this.wantBy = this._pressed() ? 'brake' : 'start';
                this.pressLatch = false;
            }
            this.startedAt = null;
            if (this.wantAt === null) return;
            const why = await this._ready();
            if (why) {
                if (t - this.wantAt > RETURN_KEEP_MS) { this.wantAt = null; this.pressedSince = null; this._say('could not come forward: ' + why + ' (brake again)'); }
                return;
            }
            this.wantAt = null;
            const pos = await this.mover.positions();
            if (!pos) { this._say('no seat position (brake again)'); return; }
            if (Math.abs(pos[0] - this.outAt) > MOVED_BY_HAND) { this._idle('moved by hand (' + this.outAt + ' -> ' + pos[0] + '): left as it is'); return; }
            this.state = 'coming forward';
            this._say(this.wantBy + ': back to your position ' + this.home);
            const why2 = await this.mover.goTo({ 0: this.home }, { from: pos });
            if (why2 === 'done') this.lastHome = this.home;
            this._idle(why2 === 'done' ? 'back in your position' : 'stopped: ' + why2);
        }
    }

    _idle(status) {
        const was = this.home !== null;
        this.state = 'idle';
        this.doorAt = null;
        this._say(status);
        this.home = null; this.outAt = null; this.brakeRest = null; this.needRelease = false;
        this.pressedSince = null; this.startedAt = null; this.wantAt = null; this.pressLatch = false;
        if (was) this._save();
    }

    _save() {
        if (!this.store) return;
        const v = this.state === 'out' ? { home: this.home, outAt: this.outAt, at: this.now(), lastHome: this.lastHome }
            : this.lastHome !== null ? { lastHome: this.lastHome } : null;
        try { this.store.save(v); } catch (e) { this.log.warn('easy exit: ' + e); }
    }

    _restore() {
        if (!this.store) return;
        let s = null;
        try { s = this.store.load(); } catch (e) { s = null; }
        if (s && Number.isFinite(s.lastHome)) this.lastHome = s.lastHome;
        if (!s || !Number.isFinite(s.home) || !Number.isFinite(s.outAt) || !Number.isFinite(s.at)) return;
        if (Math.abs(this.now() - s.at) > SAVED_KEEP_MS) { try { this.store.save(this.lastHome !== null ? { lastHome: this.lastHome } : null); } catch (e) { /* kept */ } return; }
        this.home = s.home; this.outAt = s.outAt;
        this.state = 'out';
        this.doorMovedAt = this.now();      // 0.6.4: the head unit just started: someone is at the car, watch the brake
        this.status = 'back (from before); brake or start brings it forward';
    }
}

/** The driver's door from DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus: true open, false closed, null unknown. */
function driverDoorOpen(v) {
    if (!v || typeof v !== 'object' || !('statusDoorSwitchDRD' in v)) return null;
    const d = v.statusDoorSwitchDRD;
    if (d === 1 || /_OFFEN$|^OFFEN$|OPEN/i.test(String(d))) return true;
    if (d === 0 || /GESCHLOSSEN|CLOSED/i.test(String(d))) return false;
    return null;
}

module.exports = { EasyExit, driverDoorOpen, brakingOf, COUNTS_PER_CM, DOOR_KEEP_MS };
