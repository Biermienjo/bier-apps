'use strict';
/**
 * countdown.js - Bier Route's copy of Bier Cockpit's countdown.js (ours, written for Bier Cluster; MIT here as the rest
 * of Bier Route). 0.8.3: Nathan keeps the small map and drops Bier Cluster, but wants its way of reading kept: the turn
 * and alert distances are counted down with the car's own speed between Waze readings.
 *
 * A reading is taken as "this far at the moment the picture was taken", and the distance driven since then (the speed
 * added up, Odometer) is taken off it, every step. A new reading corrects it; one within Waze's own rounding of the
 * estimate is not a correction (Waze shows metres in tens, kilometres in tenths, and from 10 km whole kilometres), so
 * the count does not jump. Bier Waze 0.2.5: before, "42 km" was taken as exact to 0.1 km, so the count kept falling
 * back to 42.
 */

/** "160 m", "1,2 km", "0 m" -> metres, or null. Miles are not counted down (shown as read). */
function parseMeters(text) {
    const m = /^\s*(\d+(?:[.,]\d+)?)\s*(km|m)\s*$/.exec(String(text || ''));
    if (!m) return null;
    const v = Number(m[1].replace(',', '.'));
    return m[2] === 'km' ? v * 1000 : v;
}

/** Waze's way of writing a distance: tens of metres under a kilometre, tenths of a kilometre from there. */
function formatMeters(m) {
    if (!(m >= 0)) return '';
    if (m < 995) return Math.round(m / 10) * 10 + ' m';
    return (Math.round(m / 100) / 10).toFixed(1).replace('.', ',') + ' km';
}

/** The distance driven: speed added up over time; at(t) gives it for a moment in the last 20 s. */
class Odometer {
    constructor() { this.m = 0; this.t = null; this.samples = []; }

    /** A speed reading (km/h) at time t (ms). */
    add(t, kmh) {
        if (this.t !== null && t > this.t && typeof this.kmh === 'number') {
            const dt = Math.min(t - this.t, 2000);              // a gap (the app busy) is not a jump
            this.m += this.kmh / 3.6 * dt / 1000;
        }
        this.t = t;
        this.kmh = typeof kmh === 'number' && isFinite(kmh) && kmh >= 0 ? kmh : this.kmh;
        const last = this.samples[this.samples.length - 1];
        if (!last || t - last[0] >= 100) this.samples.push([t, this.m]);
        while (this.samples.length > 2 && t - this.samples[0][0] > 20000) this.samples.shift();
    }

    now() { return this.m; }

    /** The distance driven at time t (interpolated; before the oldest sample: the oldest). */
    at(t) {
        const s = this.samples;
        if (!s.length) return this.m;
        if (t <= s[0][0]) return s[0][1];
        for (let i = s.length - 1; i >= 0; i--) {
            if (s[i][0] <= t) {
                const n = s[i + 1];
                if (!n) return s[i][1];                              // after the last sample (at most 0.1 s ago)
                return s[i][1] + (n[1] - s[i][1]) * (t - s[i][0]) / (n[0] - s[i][0]);
            }
        }
        return this.m;
    }
}

/** One counted-down distance (the next turn, an alert). */
class Countdown {
    constructor() { this.base = null; }

    /**
     * A reading: key (what it is the distance to: a new key starts afresh), text as Waze shows it, seen (when the picture
     * was taken), odo (the Odometer). Returns nothing; value() gives the distance now.
     */
    feed(key, text, seen, odo) {
        const meters = parseMeters(text);
        if (meters === null) { this.base = { key, text, meters: null }; return; }
        const at = typeof seen === 'number' ? seen : Date.now();
        if (this.base && this.base.key === key && this.base.seen === at) return;        // the same reading again
        const atOdo = odo.at(at);
        const fresh = { key, text, meters, seen: at, odo: atOdo };
        if (this.base && this.base.key === key && this.base.meters !== null) {
            // what this reading says now, against what the count says now
            const est = this.base.meters - (odo.now() - this.base.odo);
            const read = meters - (odo.now() - atOdo);
            // what the text can tell: "42 km" is only good to a kilometre, "4,2 km" to 100 m, "420 m" to 10 m
            const step = /km/.test(text) ? (/[.,]\d/.test(text) ? 100 : 1000) : 10;
            // within Waze's rounding (and not going up): the count is the better one, keep it
            if (Math.abs(read - est) <= step && read >= est - step) return;
        }
        this.base = fresh;
    }

    clear() { this.base = null; }

    /** The distance now as Waze would write it, or the reading as it was when it cannot be counted. */
    value(odo) {
        const b = this.base;
        if (!b) return '';
        if (b.meters === null) return b.text;
        return formatMeters(Math.max(0, b.meters - (odo.now() - b.odo)));
    }
}

module.exports = { parseMeters, formatMeters, Odometer, Countdown };
