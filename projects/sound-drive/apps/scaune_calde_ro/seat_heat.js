'use strict';
/**
 * seat_heat.js - seat heating through the seat modules (Bier Comfort 0.5.0): 2E D7 14 <level 1-3> + six zero bytes,
 * level 0 = off. On a car whose front seats have their own modules (memory seats) the modules heat the seats, not the
 * body controller (the BDC path Bier Heat used until 0.4.0, which such a car refuses).
 *
 * Facts (NamelsMissing/mgu-apps docs/sgbd-seat-heating.md, with a test on a G05; no code of theirs is used): a level set
 * this way has no duration byte and lapses after about 120 s unless it is sent again, so it is sent again every 60 s.
 * 22 D714 byte 0 reads the level now (255 = invalid). Action 254 (a workshop output test) is never sent: the gate in
 * seat_link.js refuses it.
 *
 * Before each resend the level is read: a different level (or 0) within those 120 s means the driver used the car's
 * own button, and the car's choice is then left alone.
 *
 * 0.6.1 / 0.6.3 (Nathan): while a level set this way is kept, the module leaves its own button alone and 22 D714
 * keeps reading our level. So the button itself is read while this app heats a seat: 22 D710
 * STAT_SCHALTER_SITZHEIZUNG (EdiabasX BFS_G11: 0 not pressed, 1 pressed, 2 not fitted / not coded, 255 invalid).
 * 0.6.1 stepped the level down per press, which was slow and missed taps (each read takes a while). Since 0.6.3 the
 * first press switches this app's heating off and hands the seat back: from then on the car's button works as usual.
 * Read on every tick (about four times a second) while heating; a very short tap can still be missed.
 */

const RESEND_MS = 60000;
const LAPSE_MS = 120000;
const MAX_FAILS = 3;

class SeatHeat {
    constructor(link, o) {
        this.link = link;
        this.now = (o && o.now) || Date.now;
        this.log = (o && o.log) || { info() {}, warn() {} };
        this.wants = { driver: null, passenger: null };
        this.status = { driver: '', passenger: '' };
        this.button = { driver: null, passenger: null };     // the last D710 reading (0, 1, 2, 255) or null
        this.busy = false;
    }

    /** Heat a seat at level 1-3 for minutes (0 or missing: until the car is switched off), or level 0: off. */
    set(side, level, minutes, owner) {
        if (!(side in this.wants) || !Number.isInteger(level) || level < 0 || level > 3) return false;
        const now = this.now();
        if (level === 0) {
            const was = this.wants[side];
            this.wants[side] = was && was.sentAt ? { level: 0, off: true, sentAt: 0, fails: 0 } : null;
            if (!this.wants[side]) this.status[side] = 'off';
            return true;
        }
        this.wants[side] = { level, until: minutes > 0 ? now + minutes * 60000 : Infinity, sentAt: 0, fails: 0, owner: owner || 'manual' };
        this.status[side] = 'starting level ' + level;
        return true;
    }

    /** The level this app keeps a seat at, or 0. */
    level(side) { const w = this.wants[side]; return w && !w.off ? w.level : 0; }

    /** Every comfort tick (0.6.3: about four times a second, for the button). ready: the car is in READY (no heating otherwise: it would drain the 12 V battery). */
    async tick(ready) {
        if (this.busy) return;
        this.busy = true;
        try {
            for (const side of Object.keys(this.wants)) await this._side(side, ready);
        } finally { this.busy = false; }
    }

    async _side(side, ready) {
        const w = this.wants[side];
        if (!w) return;
        const now = this.now();
        if (w.off || !ready || now >= w.until) {
            if (w.sentAt || w.off) await this.link.write(side, [0xD7, 0x14, 0, 0, 0, 0, 0, 0, 0]);
            this.wants[side] = null;
            this.status[side] = !ready ? 'off: the car is not in READY' : w.off ? 'off' : 'off: time is up';
            return;
        }
        if (w.sentAt && await this._button(side, w)) return;
        if (w.sentAt && now - w.sentAt < RESEND_MS) return;
        if (w.failedAt && now - w.failedAt < 1000) return;          // a refused write is tried again after a second
        if (w.sentAt) {
            const r = await this.link.read(side, [0xD7, 0x14]);
            const now2 = this.now();
            if (r && r[0] !== 255 && r[0] !== w.level && now2 - w.sentAt < LAPSE_MS) {
                this.wants[side] = null;
                this.status[side] = r[0] === 0 ? 'switched off with the car\'s button' : 'changed with the car\'s button: left to it';
                return;
            }
        }
        const ok = await this.link.write(side, [0xD7, 0x14, w.level, 0, 0, 0, 0, 0, 0]);
        if (this.wants[side] !== w) return;          // changed while it was sent
        if (ok) {
            w.sentAt = this.now(); w.fails = 0; w.failedAt = 0;
            this.status[side] = 'level ' + w.level + (w.until === Infinity ? '' : ', ' + Math.max(1, Math.ceil((w.until - w.sentAt) / 60000)) + ' min left');
        } else if ((w.failedAt = this.now(), ++w.fails >= MAX_FAILS)) {
            this.wants[side] = null;
            this.status[side] = 'the seat module did not take it';
            this.log.warn('seat heat ' + side + ': refused ' + MAX_FAILS + ' times');
        }
    }

    /**
     * The car's own seat-heating button (D710), read while this app keeps a level. A press (pressed after not pressed)
     * switches this app's heating off and leaves the seat to the car, whose button then works as usual. Returns true
     * when it did.
     */
    async _button(side, w) {
        const r = await this.link.read(side, [0xD7, 0x10]);
        const v = r && r.length ? r[0] : null;
        const was = this.button[side];
        if (v !== was && v !== null) this.log.info('seat heat ' + side + ': button D710 = ' + v);
        if (v !== null) this.button[side] = v;
        if (!(v === 1 && was === 0) || this.wants[side] !== w) return false;
        await this.link.write(side, [0xD7, 0x14, 0, 0, 0, 0, 0, 0, 0]);
        if (this.wants[side] === w) this.wants[side] = null;
        this.status[side] = 'off: the car\'s button has the seat again';
        return true;
    }

    /** Reads the level a seat heats at now (0-3), or null. */
    async read(side) {
        const r = await this.link.read(side, [0xD7, 0x14]);
        return r && r[0] <= 3 ? r[0] : null;
    }
}

module.exports = { SeatHeat, RESEND_MS, LAPSE_MS };
