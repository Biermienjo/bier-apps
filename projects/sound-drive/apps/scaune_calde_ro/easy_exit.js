'use strict';
/**
 * easy_exit.js - Bier Comfort's easy exit (0.5.0), driver seat only, Nathan's choice (2 Dec 2026): the driver's door
 * opens -> the seat goes back a set distance; the brake pedal pressed -> it goes back to where it was.
 *
 *  - Only while the car stands still, with the seat module checked and its forward / back motor usable.
 *  - Nothing is done when the seat is already that far back, or while another seat move runs.
 *  - The brake: the value statusBrakingDriver had when the seat went back is "not pressed"; another valid value (0-2,
 *    or an enum name; 3 and ..._UNGUELTIG are invalid) held for a quarter second is "pressed".
 *  - The seat moved by hand in between (more than 15 counts from where easy exit left it): it does not go back; that
 *    seat is left as the driver set it.
 *  - Any stop of a move (a seat switch, the car rolling, ...) ends easy exit for this time.
 */

const COUNTS_PER_CM = 20;           // forward / back motor, about (snorkmitzumi's G26: ~544 counts over the travel)
const MOVED_BY_HAND = 15;
const BRAKE_CONFIRM_MS = 250;

class EasyExit {
    /** mover: the driver seat's SeatMover; o.enabled(), o.cm() (distance), o.now(), o.log. */
    constructor(mover, o) {
        this.mover = mover;
        this.enabled = o.enabled;
        this.cm = o.cm;
        this.now = o.now || Date.now;
        this.log = o.log || { info() {}, warn() {} };
        this.state = 'idle';
        this.status = '';
        this.doorOpen = null;
        this.doorEdge = false;
        this.home = null;
        this.outAt = null;
        this.brakeRest = null;
        this.brakeNow = null;
        this.pressedSince = 0;
        this.busy = false;
    }

    /** The driver's door: true open, false closed, null unknown. An opening is remembered until tick() takes it. */
    door(open) {
        if (open === true && this.doorOpen === false) this.doorEdge = true;
        if (open === true || open === false) this.doorOpen = open;
    }

    /** statusBrakingDriver as the car sends it: a small number (3 = invalid) or an enum name (..._UNGUELTIG = invalid). */
    brake(raw) {
        const v = typeof raw === 'number' ? (Number.isInteger(raw) && raw >= 0 && raw <= 2 ? raw : null)
            : typeof raw === 'string' && raw.trim() && !/INVALID|UNGUELTIG|UNKNOWN|SIGNAL_UN/i.test(raw) ? raw.trim().toUpperCase() : null;
        if (v === null) { this.brakeNow = null; this.pressedSince = 0; return; }
        const pressed = this.brakeRest !== null && v !== this.brakeRest;
        if (!pressed) this.pressedSince = 0;
        else if (!this.pressedSince) this.pressedSince = this.now();
        this.brakeNow = v;
    }

    _pressed() { return this.pressedSince > 0 && this.now() - this.pressedSince >= BRAKE_CONFIRM_MS; }

    /** Every few hundred ms. */
    async tick() {
        if (this.busy) return;
        this.busy = true;
        try { await this._tick(); } finally { this.busy = false; }
    }

    async _tick() {
        const edge = this.doorEdge;
        this.doorEdge = false;
        if (!this.enabled()) { if (this.state !== 'idle') this._idle('switched off'); return; }
        if (this.state === 'idle') {
            if (!edge || this.mover.busy() || !this.mover.usable(0) || !this.mover.speedOk()) return;
            const pos = await this.mover.positions();
            if (!pos) return;
            const x = this.mover.info.motors[0];
            const target = Math.max(x.minus + 3, pos[0] - Math.round(this.cm() * COUNTS_PER_CM));
            if (pos[0] - target < 10) { this.status = 'the seat is already back'; return; }
            this.home = pos[0];
            this.brakeRest = this.brakeNow;
            this.pressedSince = 0;
            this.state = 'going back';
            this.status = 'going back for getting out';
            const why = await this.mover.goTo({ 0: target });
            if (why !== 'done') { this._idle('stopped: ' + why); return; }
            const after = await this.mover.positions();
            this.outAt = after ? after[0] : target;
            this.state = 'out';
            this.status = 'back; the brake brings it forward again';
            return;
        }
        if (this.state === 'out') {
            if (this.brakeRest === null && this.brakeNow !== null) this.brakeRest = this.brakeNow;   // learnt late
            if (!this._pressed() || this.mover.busy() || !this.mover.speedOk()) return;
            const pos = await this.mover.positions();
            if (!pos) return;
            if (Math.abs(pos[0] - this.outAt) > MOVED_BY_HAND) { this._idle('moved by hand: left as it is'); return; }
            this.state = 'coming forward';
            this.status = 'brake: back to your position';
            const why = await this.mover.goTo({ 0: this.home });
            this._idle(why === 'done' ? 'back in your position' : 'stopped: ' + why);
        }
    }

    _idle(status) {
        this.state = 'idle';
        this.status = status;
        this.home = null; this.outAt = null; this.brakeRest = null; this.pressedSince = 0;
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

module.exports = { EasyExit, driverDoorOpen, COUNTS_PER_CM };
