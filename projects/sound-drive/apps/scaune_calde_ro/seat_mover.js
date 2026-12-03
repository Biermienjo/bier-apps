'use strict';
/**
 * seat_mover.js - moves one front seat's motors (Bier Comfort 0.5.0), through seat_link.js.
 *
 * Facts it relies on (snorkmitzumi's seat findings, CC BY-NC 4.0; no code of theirs is used):
 *  - D704: data byte 0 = 1 when the module is initialised; from data byte 48 the learned end stops, a u16 pair per
 *    motor (plus, then minus). D702: the Hall counters, 8 x u16 (around 0x8000). D708: each motor's state (0 idle,
 *    1 running plus, 2 running minus, 3 not fitted). D712: the seat switches (all zero when nothing is pressed).
 *  - 2E D7 08 <motor> <action> <power> starts or stops one motor; a motor runs until it is told to stop, and the
 *    module runs one such motor at a time.
 *
 * Every run stops (and is told STOP twice) on: release (hold), the target reached (goTo), a seat switch pressed, a
 * motor state that is not ours, another motor running, the car not known to stand still, the learned end stop near,
 * the counter moving the wrong way, no answer for 2.5 s, 10 s of holding or 60 s in all, or stop(). Whatever is
 * unexpected (counters or end stops that are not plausible) leaves that motor alone.
 */

const MOTORS = [
    { m: 0, key: 'SLV', name: 'Forward / back', plus: 'Forward', minus: 'Back' },
    { m: 1, key: 'SHV', name: 'Height', plus: 'Up', minus: 'Down' },
    { m: 2, key: 'LNV', name: 'Backrest', plus: 'Upright', minus: 'Recline' },
    { m: 3, key: 'SNV', name: 'Seat tilt', plus: 'Tilt +', minus: 'Tilt -' },
    { m: 4, key: 'KHV', name: 'Headrest', plus: 'Up', minus: 'Down' },
];
const PLUS = 1, MINUS = 2, STOP = 0, POWER = 100;
const POLL_MS = 60;
// 0.5.9: on the car a look takes 0.8-1.9 s, so 2.5 s without an answer and 1.5 s to see the motor run stopped good moves
const HOLD_MAX_MS = 10000, RUN_MAX_MS = 60000, SILENT_MS = 6000, START_MS = 3000;
const EDGE = 3;                 // keep this many counts inside the learned end stops
const CLOSE = 8;                // a target this close is reached
const NEAR = 0x8000, SPAN = 6000;      // counters and end stops must lie within NEAR +- SPAN
const u16 = (b, i) => (b && b.length >= i + 2 ? b[i] * 256 + b[i + 1] : null);

class SeatMover {
    /**
     * link: seat_link's link; side 'driver' | 'passenger'; o.speedOk() true while the car is known to stand still;
     * o.now(), o.sleep(ms) (tests pass their own); o.log.
     */
    constructor(link, side, o) {
        this.link = link; this.side = side;
        this.now = o.now || Date.now;
        this.sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
        this.speedOk = o.speedOk;
        this.log = o.log || { info() {}, warn() {} };
        this.info = { ok: false, reason: 'not checked yet', motors: [] };
        this.pos = [];
        // learned per motor (0.5.5): how far it goes on after the reading that decided to stop (the STOP's way there
        // and the motor running down); null until the first stop
        this.coast = MOTORS.map(() => null);
        this.speed = MOTORS.map(() => null);     // counts per ms while running, measured on the last move
        this.run = null;                         // { kind, cancel, held }
        this.lastStop = '';
    }

    /** Reads what the module says about itself. Moves are only allowed for the motors this finds usable. */
    async probe() {
        const init = await this.link.read(this.side, [0xD7, 0x04]);
        if (!init) return this._info(false, 'the seat module did not answer');
        if (init[0] !== 1) return this._info(false, 'the seat module is not initialised');
        const states = await this.link.read(this.side, [0xD7, 0x08]);
        const pos = await this.link.read(this.side, [0xD7, 0x02]);
        if (!states || states.length < MOTORS.length || !pos || pos.length < 16) return this._info(false, 'no motor states or positions');
        this.pos = MOTORS.map((d) => u16(pos, d.m * 2));
        const motors = MOTORS.map((d) => {
            const fitted = states[d.m] !== 3;
            const plus = u16(init, 48 + d.m * 4), minus = u16(init, 50 + d.m * 4), p = this.pos[d.m];
            const near = (v) => v !== null && Math.abs(v - NEAR) <= SPAN;
            let why = '';
            if (!fitted) why = 'not fitted';
            else if (!near(plus) || !near(minus) || !(plus - minus >= 20)) why = 'end stops not plausible';
            else if (!near(p) || p < minus - 60 || p > plus + 60) why = 'position not plausible';
            return { m: d.m, fitted, usable: !why, why, plus, minus };
        });
        this.info = { ok: motors.some((x) => x.usable), reason: '', motors };
        if (!this.info.ok) this.info.reason = 'no motor that can be moved safely';
        return this.info;
    }

    _info(ok, reason) { this.info = { ok, reason, motors: [] }; return this.info; }

    usable(m) { const x = this.info.motors[m]; return !!(this.info.ok && x && x.usable); }

    busy() { return !!this.run; }

    /** Ends whatever runs (the motor is stopped by the run itself). */
    stop(why) { if (this.run) this.run.cancel = why || 'stopped'; }

    /** Hold to move: runs until release(), at most 10 s. Resolves with why it stopped. */
    hold(m, dir) {
        if (dir !== PLUS && dir !== MINUS) return Promise.resolve('bad direction');
        if (this.run) return Promise.resolve('busy');
        const run = this.run = { kind: 'hold', held: true, cancel: '', m };
        return this._drive(m, dir, HOLD_MAX_MS, null, () => (run.held ? '' : 'released'))
            .then((r) => { this.run = null; this.lastStop = r.why; return r.why; });
    }

    /**
     * 0.5.9: STOP goes out at once (past the reads in line), not at the next look: a look takes up to 2 s on the car, and
     * the seat ran on that long after the finger came off. The run still ends (and stops it again) at its next look.
     */
    release() {
        const run = this.run;
        if (!run || run.kind !== 'hold' || !run.held) return;
        run.held = false;
        this._stopMotor(run.m).catch(() => {});
    }

    /**
     * To a stored position: targets { motor: counter } (only usable motors), one motor after another. Resolves with
     * 'done' or why it stopped.
     * 0.5.5 (Nathan: the seat went back and forth in small pieces and still ended beside his position): each motor
     * stops ahead of the target by what it learned it runs on after a stop, then gets at most one correction, and
     * only when the error is larger than such a run-on (a shorter correction cannot be done, it only overshoots the
     * other way). Before, up to three passes each could reverse.
     * 0.5.7 (the car's log: a look takes 0.8-1.9 s, the seat ~23 counts a second): when the target comes before the
     * next look, the STOP is timed from the speed instead of waiting for that look. o.correct false: no correction
     * (easy exit's way back, where a centimetre does not matter).
     */
    goTo(targets, o) {
        const correct = !(o && o.correct === false);
        const from = o && o.from;            // 0.5.8: positions just read by the caller: two reads fewer before it moves
        if (this.run) return Promise.resolve('busy');
        const run = this.run = { kind: 'goto', cancel: '' };
        const started = this.now();
        const go = async () => {
            for (const d of MOTORS) {
                if (!(d.m in targets) || !this.usable(d.m)) continue;
                const x = this.info.motors[d.m];
                const target = Math.max(x.minus + EDGE, Math.min(x.plus - EDGE, Math.round(targets[d.m])));
                for (let pass = 0; pass < 2; pass++) {
                    const here = pass === 0 && from && Number.isFinite(from[d.m]) ? from[d.m] : await this._position(d.m);
                    if (here === null) return 'no position';
                    if (Math.abs(here - target) <= CLOSE) break;
                    const dir = target > here ? PLUS : MINUS;
                    const left = RUN_MAX_MS - (this.now() - started);
                    if (left <= 0) return 'time';
                    if (pass === 1 && !correct) break;
                    if (pass === 1) {
                        // the correction: a pulse timed from the speed and run-on just measured, because the position
                        // may only be read after a short move is already past its target; too short to time: as close
                        // as it gets
                        const rate = this.speed[d.m], c = this.coast[d.m] || 0;
                        if (!rate) break;
                        const ms = Math.round((Math.abs(target - here) - 1.5 * c) / rate);      // a pulse also waits for its start: on the short side
                        if (ms < 20) break;
                        const why = await this._pulse(d.m, dir, Math.min(ms, 3000));
                        if (why !== 'done') return why;
                        await this._settled(d.m);
                        break;
                    }
                    const r = await this._drive(d.m, dir, left, here, (p, rate, cycle, fresh) => {
                        if (!fresh) return '';
                        const c = this.coast[d.m] !== null ? this.coast[d.m] : 2;
                        const remain = (dir === PLUS ? target - p : p - target) - c;    // still to go before STOP is sent
                        if (remain <= 0) return 'target';
                        const v = Math.abs(rate);
                        return v > 0 && remain / v < cycle * 1.1 ? Math.round(remain / v) : '';   // before the next look: timed
                    });
                    if (r.why !== 'target') return r.why;
                    if (r.rate > 0) this.speed[d.m] = r.rate;
                    // where it came to rest, against the reading that stopped it: learned for this motor's next stop
                    const after = await this._settled(d.m);
                    if (after !== null && r.pos !== null) {
                        const over = Math.min(150, Math.abs(after - r.pos));
                        const c = this.coast[d.m];
                        this.coast[d.m] = c === null ? over : Math.round((c + over) / 2);
                    }
                }
            }
            return 'done';
        };
        return go().then((why) => { this.run = null; this.lastStop = why; return why; });
    }

    /** The counters now (all motors), or null. */
    async positions() {
        const pos = await this.link.read(this.side, [0xD7, 0x02]);
        if (!pos || pos.length < 16) return null;
        this.pos = MOTORS.map((d) => u16(pos, d.m * 2));
        return this.pos.slice();
    }

    async _position(m) { const p = await this.positions(); return p ? p[m] : null; }

    /** A timed run for a correction: started, stopped after ms (checked every 40 ms: cancel, standing still). */
    async _pulse(m, dir, ms) {
        if (!this.usable(m)) return 'not usable';
        if (!this.speedOk()) return 'not standing still';
        const x = this.info.motors[m], here = this.pos[m];
        const room = dir === PLUS ? x.plus - EDGE - here : here - (x.minus + EDGE);
        if (here === null || room <= (this.coast[m] || 0) + (this.speed[m] || 0) * ms) return 'end stop';
        const run = this.run;
        if (!await this.link.write(this.side, [0xD7, 0x08, m, dir, POWER])) { await this._stopMotor(m); return 'refused'; }
        const t0 = this.now();
        let why = '';
        while (!why && this.now() - t0 < ms) {
            await this.sleep(Math.min(40, ms - (this.now() - t0)));
            if (run && run.cancel) why = run.cancel;
            else if (!this.speedOk()) why = 'not standing still';
        }
        await this._stopMotor(m);
        this.log.info('seat ' + this.side + ' motor ' + m + (dir === PLUS ? ' +' : ' -') + ': pulse ' + ms + ' ms from ' + here + (why ? ' (' + why + ')' : ''));
        return why || 'done';
    }

    /** The counter once the motor has run down (two readings alike, at most ~1 s). */
    async _settled(m) {
        let last = null;
        for (let i = 0; i < 6; i++) {
            await this.sleep(i ? 150 : 200);
            const p = await this._position(m);
            if (p !== null && last !== null && Math.abs(p - last) <= 1) return p;
            if (p !== null) last = p;
        }
        return last;
    }

    /** Tells a motor STOP until the module says yes (at most ~1 s), and once more. */
    async _stopMotor(m) {
        let ok = false;
        for (let i = 0; i < 10 && !ok; i++) {
            ok = await this.link.write(this.side, [0xD7, 0x08, m, STOP, POWER], true);
            if (!ok) await this.sleep(80);
        }
        await this.link.write(this.side, [0xD7, 0x08, m, STOP, POWER], true);
        if (!ok) this.log.warn('seat ' + this.side + ' motor ' + m + ': STOP not confirmed');
        return ok;
    }

    /**
     * One motor in one direction until shouldStop(position, rate, cycleMs, fresh) says why, or a safety stop. Returns
     * { why, pos }. The motor is always told STOP before this returns.
     */
    async _drive(m, dir, maxMs, known, shouldStop) {
        const x = this.info.motors[m];
        if (!this.usable(m)) return { why: 'not usable', pos: null };
        if (!this.speedOk()) return { why: 'not standing still', pos: null };
        const start = Number.isFinite(known) ? known : await this._position(m);
        if (start === null) return { why: 'no position', pos: null };
        if (dir === PLUS ? start >= x.plus - EDGE : start <= x.minus + EDGE) return { why: 'end stop', pos: start };
        const run = this.run, t0 = this.now();
        if (!await this.link.write(this.side, [0xD7, 0x08, m, dir, POWER])) {
            await this._stopMotor(m);
            return { why: 'refused', pos: start };
        }
        let why = '', p = start, lastP = start, lastT = t0, rate = 0, cycle = POLL_MS, heard = t0, n = 0;
        while (!why) {
            await this.sleep(POLL_MS);
            // 0.5.5: the position every look, the motor states and seat switches every second look: the position
            // comes about twice as often, so a stop lands closer to where it was meant to
            const full = n++ % 2 === 0;
            const st = full ? await this.link.read(this.side, [0xD7, 0x08]) : null;
            const sw = full ? await this.link.read(this.side, [0xD7, 0x12]) : null;
            const ps = await this.link.read(this.side, [0xD7, 0x02]);
            const t = this.now();
            if (ps && (!full || (st && sw))) heard = t;
            if (ps) {
                p = u16(ps, m * 2);
                if (t > lastT) { rate = (p - lastP) / (t - lastT); cycle = t - lastT; }
                lastP = p; lastT = t;
            }
            if (run && run.cancel) why = run.cancel;
            else if (!this.speedOk()) why = 'not standing still';
            else if (sw && sw.some((b) => b !== 0)) why = 'seat switch';
            else if (t - heard > SILENT_MS) why = 'no answer';
            else if (st && st.some((s, i) => i !== m && i < MOTORS.length && (s === PLUS || s === MINUS))) why = 'another motor runs';
            else if (st && st[m] !== dir && t - t0 > START_MS) why = 'motor not running';
            else if (ps && (dir === PLUS ? p - start < -5 : p - start > 5)) {
                why = 'wrong direction';
                x.usable = false; x.why = 'moved the wrong way';
            } else {
                // the caller's reason first (a target is always inside the end stops), then the end stop and the time;
                // a number: stop that many ms from now (0.5.7), checking only cancel and standing still meanwhile
                why = shouldStop(p, rate, cycle, !!ps) || '';
                if (typeof why === 'number') {
                    const wait = why, tw = this.now();
                    why = '';
                    while (!why && this.now() - tw < wait) {
                        await this.sleep(Math.max(1, Math.min(40, wait - (this.now() - tw))));
                        if (run && run.cancel) why = run.cancel;
                        else if (!this.speedOk()) why = 'not standing still';
                    }
                    if (!why) { why = 'target'; p = Math.round(p + (dir === PLUS ? 1 : -1) * Math.abs(rate) * (this.now() - t)); }
                }
                if (!why && ps && (dir === PLUS ? p + Math.abs(rate) * cycle >= x.plus - EDGE : p - Math.abs(rate) * cycle <= x.minus + EDGE)) why = 'end stop';
                else if (!why && t - t0 > maxMs) why = 'time';
            }
        }
        await this._stopMotor(m);
        this.log.info('seat ' + this.side + ' motor ' + m + (dir === PLUS ? ' +' : ' -') + ': ' + start + ' -> ' + p + ' (' + why +
            ', ' + (this.now() - t0) + ' ms, look every ' + Math.round(cycle) + ' ms)');
        return { why, pos: p, rate: Math.abs(rate) };
    }
}

module.exports = { SeatMover, MOTORS, PLUS, MINUS, STOP, HOLD_MAX_MS, RUN_MAX_MS, EDGE, CLOSE };
