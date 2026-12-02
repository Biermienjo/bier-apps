'use strict';
/**
 * brake_dsc.js - easy exit's brake pedal, read from the DSC (0x29) over diagnosis (0.5.4; read only).
 *
 * Nathan's car never sends StabilizationManagement.statusBrakingDriver to the app (the Exit page said "not seen", car on
 * or off), so the brake is asked of the DSC itself: the master cylinder's pressure (DBE5, or DB29 on other DSC
 * software) and the pedal's travel (DBF5). Values are big-endian signed 16-bit words after 62 <DID>; 7FFF / 8000 mean no
 * value; pressure in 0.1 bar, travel in 0.01 mm. Pressed: at least 3 bar, or the pedal 4 mm past the least travel seen.
 * Whether the DSC answers with the car switched off is not known yet: the Exit page shows it.
 */

const PRESS_BAR = 3;
const PRESS_MM = 4;
const SILENT_AFTER = 3;          // no answer this many times in a row: one read a poll (0.5.8; was all, every 5 s:
                                 // a tap on the brake fell between two)

function word(d, off) {
    if (!d || d.length < off + 2) return null;
    const u = (d[off] << 8) | d[off + 1];
    if (u === 0x7FFF || u === 0x8000) return null;
    return u >= 0x8000 ? u - 0x10000 : u;
}

/** Master cylinder pressure in bar from DBE5 (two channels at 0 and 2) or DB29 (at 0), or null. */
function pressureOf(did, d) {
    const bar = (w) => (w === null ? null : w / 10 >= -5 && w / 10 <= 250 ? Math.max(0, w / 10) : null);
    const vals = did === 0xDBE5 ? [bar(word(d, 0)), bar(word(d, 2))] : [bar(word(d, 0))];
    const ok = vals.filter((v) => v !== null);
    return ok.length ? Math.max.apply(null, ok) : null;
}

/** Pedal travel in mm from DBF5 (at 0), or null. */
function travelOf(d) {
    const w = word(d, 0);
    return w === null || w / 100 < -50 || w / 100 > 200 ? null : w / 100;
}

class DscBrake {
    /** link: seat_link's link (read('dsc', did)); o.now. */
    constructor(link, o) {
        this.link = link;
        this.now = (o && o.now) || Date.now;
        this.pressDid = undefined;       // undefined: not asked yet; 0: neither pressure DID answers
        this.travelOk = undefined;
        this.bar = null;
        this.mm = null;
        this.restMm = null;
        this.misses = 0;
        this.askedAt = 0;
        this.seenAt = 0;
        this.busy = false;
    }

    async _read(did) {
        return this.link.read('dsc', [did >> 8, did & 255]);
    }

    /** One reading (pressure and travel). Returns pressed() afterwards, or null when the DSC gave nothing. */
    async poll() {
        if (this.busy) return null;
        const t = this.now();
        this.busy = true;
        this.askedAt = t;
        try {
            if (this.misses >= SILENT_AFTER) {
                // silent (the car off, say): one identifier each time, the one that answered before
                const did = this.pressDid || (this.travelOk ? 0xDBF5 : 0xDBE5);
                const d = await this._read(did);
                const val = did === 0xDBF5 ? travelOf(d) : pressureOf(did, d);
                if (val === null) { this.misses++; return null; }
                if (did === 0xDBF5) { this.mm = val; this.restMm = this.restMm === null ? val : Math.min(this.restMm, val); this.travelOk = true; }
                else { this.bar = val; this.pressDid = did; }
                this.misses = 0; this.seenAt = this.now();
                return this.pressed();
            }
            let got = false;
            if (this.pressDid === undefined) {
                for (const did of [0xDBE5, 0xDB29]) {
                    const d = await this._read(did);
                    const p = pressureOf(did, d);
                    if (p !== null) { this.pressDid = did; this.bar = p; got = true; break; }
                }
                if (!got) this.pressDid = this.misses + 1 >= SILENT_AFTER ? 0 : undefined;
            } else if (this.pressDid) {
                const p = pressureOf(this.pressDid, await this._read(this.pressDid));
                if (p !== null) { this.bar = p; got = true; }
            }
            if (this.travelOk !== false) {
                const mm = travelOf(await this._read(0xDBF5));
                if (mm !== null) {
                    this.travelOk = true; this.mm = mm; got = true;
                    this.restMm = this.restMm === null ? mm : Math.min(this.restMm, mm);
                } else if (this.travelOk === undefined && this.misses + 1 >= SILENT_AFTER) this.travelOk = false;
            }
            if (this.pressDid === undefined && this.travelOk) this.pressDid = 0;        // travel only: stop asking for pressure
            if (got) { this.misses = 0; this.seenAt = this.now(); } else this.misses++;
            if (this.pressDid === 0 && this.travelOk === false) { this.pressDid = undefined; this.travelOk = undefined; }   // ask both again later
            return got ? this.pressed() : null;
        } finally {
            this.busy = false;
        }
    }

    /** true / false from the last reading (at most 1 s old), null when there is none. */
    pressed() {
        if (!this.seenAt || this.now() - this.seenAt > 1000) return null;
        const byBar = this.bar !== null && this.bar >= PRESS_BAR;
        const byMm = this.mm !== null && this.restMm !== null && this.mm - this.restMm >= PRESS_MM;
        return byBar || byMm;
    }

    /** For the Exit page. */
    text() {
        if (!this.askedAt) return 'DSC not asked yet';
        if (!this.seenAt || this.now() - this.seenAt > 3000) return 'DSC no answer';
        const p = this.pressed();
        return (p ? 'pressed' : 'released') + (this.bar !== null ? ', ' + this.bar.toFixed(1) + ' bar' : '') +
            (this.mm !== null ? ', pedal ' + (this.mm - this.restMm).toFixed(1) + ' mm' : '');
    }
}

module.exports = { DscBrake, pressureOf, travelOf, PRESS_BAR, PRESS_MM };
