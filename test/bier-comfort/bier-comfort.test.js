'use strict';
// Bier Comfort (0.6.4, was Bier Heat): moving, heating and easy exit against a stand-in seat module on a virtual clock.
// From the repo root: node test/bier-comfort/bier-comfort.test.js
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '../../projects/sound-drive/apps/scaune_calde_ro');
const { allowedWrite, allowedRead, createLink } = require(APP + '/seat_link');
const { SeatMover, PLUS, MINUS, EDGE, CLOSE } = require(APP + '/seat_mover');
const { SeatHeat, RESEND_MS } = require(APP + '/seat_heat');
const { EasyExit, driverDoorOpen, COUNTS_PER_CM } = require(APP + '/easy_exit');
const { DscBrake, pressureOf, travelOf } = require(APP + '/brake_dsc');
const { createComfort } = require(APP + '/comfort');

// ---- a virtual clock and a stand-in seat module (the facts in seat_mover.js / seat_heat.js) ----
function world(opts) {
    const o = Object.assign({ fitted: [1, 1, 1, 1, 1, 0, 0, 0], plus: [0x8000 + 520, 0x8000 + 118, 0x8000 + 52, 0x8000 + 100, 0x8000 + 132],
        minus: [0x8000 - 18, 0x8000 - 360, 0x8000 - 1450, 0x8000 - 110, 0x8000 - 112], rate: 40, latency: 20, runOn: 0 }, opts || {});
    const w = { t: 0, sent: [], silent: false, inverted: false, switches: 0, init: 1, heat: 0, heatAt: 0, refuseHeat: false,
        dscSilent: false, brakeBar: 0, pedalMm: 12 };
    w.pos = [0x8000 + 200, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000];
    w.run = null;                    // { m, dir }
    w.coast = null;                  // { m, dir, until }: a motor running down after STOP
    const advance = (ms) => {
        const move = (r, t) => {
            const d = (w.inverted ? -1 : 1) * (r.dir === PLUS ? 1 : -1) * o.rate * t / 1000;
            w.pos[r.m] += d;
            // the module's own protection: never past the mechanical ends (+ 15 beyond the learned ones)
            w.pos[r.m] = Math.max(o.minus[r.m] - 15, Math.min(o.plus[r.m] + 15, w.pos[r.m]));
        };
        if (w.run) move(w.run, ms);
        if (w.coast) { const t = Math.min(ms, w.coast.until - w.t); if (t > 0) move(w.coast, t); if (w.t + ms >= w.coast.until) w.coast = null; }
        if (w.heat && w.t - w.heatAt > 120000) w.heat = 0;          // a level set by diagnosis lapses after ~120 s
        w.t += ms;
    };
    w.now = () => w.t;
    // a sleep yields to the event loop, so a test can release a button while a move runs
    w.sleep = (ms) => new Promise((r) => setImmediate(() => { advance(ms); r(); }));
    const u16 = (v) => [(Math.round(v) >> 8) & 255, Math.round(v) & 255];
    w.diag = {
        p: {},
        physical(address, sid, data, timeoutMs, accept) {
            w.sent.push([address, sid].concat(data));
            advance(o.latency);
            if (w.silent || (address === 0x29 && w.dscSilent)) { advance(timeoutMs); return Promise.resolve(null); }
            const did = data[0] * 256 + data[1];
            if (address === 0x29) {             // the DSC: brake pressure (0.1 bar) and pedal travel (0.01 mm)
                const body = did === 0xDBE5 ? [...u16(w.brakeBar * 10), ...u16(w.brakeBar * 10), 0, 0, 0, 0, 0, 0, 0, 0]
                    : did === 0xDBF5 ? [...u16(w.pedalMm * 100), 0, 0, 0, 0, 0, 0] : null;
                const reply = body ? [0x62, data[0], data[1]].concat(body) : [0x7F, 0x22, 0x31];
                return Promise.resolve(!accept || accept(reply) ? reply : null);
            }
            let reply = null;
            if (sid === 0x22) {
                let body = null;
                if (did === 0xD704) {
                    body = new Array(48 + 32).fill(0); body[0] = w.init;
                    for (let m = 0; m < 5; m++) { body.splice(48 + m * 4, 2, ...u16(o.plus[m])); body.splice(50 + m * 4, 2, ...u16(o.minus[m])); }
                } else if (did === 0xD708) body = o.fitted.map((f, m) => (!f ? 3 : w.run && w.run.m === m ? w.run.dir : 0));
                else if (did === 0xD702) body = [].concat(...w.pos.map(u16));
                else if (did === 0xD712) body = new Array(20).fill(0).map((_, i) => (i === 3 ? w.switches : 0));
                else if (did === 0xD714) body = [w.heat, 20, 0, 20, 0, 0, 0, 0];
                else if (did === 0xD710 && w.button !== undefined) body = [w.button, 0, 0, 0];
                reply = body ? [0x62, data[0], data[1]].concat(body) : [0x7F, 0x22, 0x31];
            } else if (sid === 0x2E && did === 0xD708) {
                const [m, act] = data.slice(2);
                if (act === 0) { if (w.run && w.run.m === m) { if (o.runOn) w.coast = Object.assign({ until: w.t + o.runOn }, w.run); w.run = null; } }
                else { w.run = { m, dir: act }; if (w.firstRunAt === undefined) w.firstRunAt = w.t; }   // one motor at a time
                reply = [0x6E, 0xD7, 0x08];
            } else if (sid === 0x2E && did === 0xD714) {
                if (w.refuseHeat) reply = [0x7F, 0x2E, 0x22];
                else { w.heat = data[2]; w.heatAt = w.t; reply = [0x6E, 0xD7, 0x14]; }
            }
            return Promise.resolve(reply && (!accept || accept(reply)) ? reply : null);
        },
    };
    const { replyTo } = require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag'));
    w.link = createLink(w.diag, replyTo);
    w.stops = () => w.sent.filter((s) => s[1] === 0x2E && s[2] === 0xD7 && s[3] === 0x08 && s[5] === 0).length;
    return w;
}
const quiet = { info() {}, warn() {} };
const mover = (w, standstill) => new SeatMover(w.link, 'driver', { now: w.now, sleep: w.sleep, speedOk: standstill || (() => true), log: quiet });

(async () => {
    // 1. the gate: only the two writes, only to the seat modules
    assert.ok(allowedWrite(0x6D, [0xD7, 0x08, 0, 1, 100]) && allowedWrite(0x6E, [0xD7, 0x14, 2, 0, 0, 0, 0, 0, 0]));
    [[0x6D, [0xD7, 0x19, 0]], [0x6D, [0xDA, 0xFC, 0]], [0x6D, [0xD7, 0x14, 254, 50, 50, 1, 0, 0, 0]], [0x6D, [0xD7, 0x14, 2, 0, 0, 0, 0, 0, 1]],
        [0x40, [0xD7, 0x08, 0, 1, 100]], [0x6D, [0xD7, 0x08, 5, 1, 100]], [0x6D, [0xD7, 0x08, 0, 3, 100]], [0x6D, [0xD7, 0x08, 0, 1, 0]],
        [0x6D, [0xD7, 0x2C, 0, 0]], [0x6D, [0xA7, 0x03]]].forEach(([a, d]) => assert.ok(!allowedWrite(a, d), 'refused: ' + a.toString(16) + ' ' + JSON.stringify(d)));
    assert.ok(allowedRead(0x6D, [0xD7, 0x04]) && !allowedRead(0x6D, [0xD7, 0x19]) && !allowedRead(0x40, [0xE4, 0x32]));
    assert.ok(allowedRead(0x29, [0xDB, 0xE5]) && allowedRead(0x29, [0xDB, 0xF5]) && !allowedRead(0x29, [0xD7, 0x02]), 'the DSC: only its brake readings');
    assert.ok(!allowedWrite(0x29, [0xDB, 0xE5, 0]), 'nothing is ever written to the DSC');
    {
        const w = world();
        assert.strictEqual(await w.link.write('driver', [0xD7, 0x19, 0]), false);
        assert.strictEqual(w.sent.length, 0, 'a blocked write never reaches the car');
    }
    console.log('ok   gate: only D708 moves and D714 levels 0-3, only to 0x6D / 0x6E; the DSC read only');

    // 2. probe: usable motors; not fitted; end stops or counters that are not plausible leave a motor alone
    {
        const w = world();
        const mv = mover(w);
        const info = await mv.probe();
        assert.ok(info.ok && [0, 1, 2, 3, 4].every((m) => mv.usable(m)), JSON.stringify(info));
        const w2 = world({ fitted: [1, 1, 0, 1, 0, 0, 0, 0] });
        const m2 = mover(w2); await m2.probe();
        assert.ok(m2.usable(0) && !m2.usable(2) && m2.info.motors[2].why === 'not fitted');
        const w3 = world({ plus: [0x0280, 0x8000 + 118, 0x8000 + 52, 0x8000 + 100, 0x8000 + 132] });     // a counter read the wrong way round
        const m3 = mover(w3); await m3.probe();
        assert.ok(!m3.usable(0) && m3.usable(1), 'implausible end stops: that motor is left alone');
        const w4 = world(); w4.init = 0;
        assert.strictEqual((await mover(w4).probe()).ok, false, 'not initialised: nothing moves');
        const w5 = world(); w5.silent = true;
        assert.strictEqual((await mover(w5).probe()).ok, false, 'no answer: nothing moves');
    }
    console.log('ok   probe: only plausible, fitted motors of an initialised module are usable');

    // 3. hold: moves while held, stops on release with STOP sent
    {
        const w = world();
        const mv = mover(w); await mv.probe();
        const p0 = w.pos[0];
        const done = mv.hold(0, PLUS);
        // release after about a second of virtual time
        const holdFor = async () => { while (w.t < 1000) await new Promise((r) => setImmediate(r)); mv.release(); };
        const why = await Promise.race([done, holdFor().then(() => done)]);
        assert.ok(why === 'released', why);
        assert.strictEqual(w.run, null, 'the motor stopped');
        assert.ok(w.stops() >= 2, 'STOP sent (twice)');
        assert.ok(w.pos[0] > p0, 'it went forward');
    }
    {
        const w = world();
        const mv = mover(w); await mv.probe();
        const why = await mv.hold(1, MINUS);                 // never released
        assert.ok(why === 'time' || why === 'end stop', why);
        assert.ok(w.t <= 11500 || why === 'end stop', 'stops within 10 s of holding');
        assert.strictEqual(w.run, null);
    }
    console.log('ok   hold: moves while held, STOP on release, at most 10 s');

    // 4. safety stops: a seat switch, the car rolling, no answer, the end stop, the wrong direction, another motor
    {
        let w = world(), mv = mover(w); await mv.probe();
        let p = mv.hold(0, MINUS); w.switches = 0x10;
        assert.strictEqual(await p, 'seat switch'); assert.strictEqual(w.run, null);

        let still = true;
        w = world(); mv = mover(w, () => still); await mv.probe();
        p = mv.hold(0, MINUS); still = false;
        assert.strictEqual(await p, 'not standing still'); assert.strictEqual(w.run, null);
        assert.strictEqual(await mv.hold(0, MINUS), 'not standing still', 'and nothing starts while it rolls');

        w = world(); mv = mover(w); await mv.probe();
        p = mv.hold(0, PLUS); await w.sleep(300); w.silent = true;
        const why = await p;
        assert.strictEqual(why, 'no answer');

        w = world(); mv = mover(w); await mv.probe();
        w.pos[0] = 0x8000 + 520 - 30;                        // near the learned forward end stop
        assert.strictEqual(await mv.hold(0, PLUS), 'end stop');
        assert.ok(w.pos[0] <= 0x8000 + 520, 'stopped before the learned end stop: ' + (w.pos[0] - 0x8000));

        w = world(); w.inverted = true; mv = mover(w); await mv.probe();
        assert.strictEqual(await mv.hold(3, PLUS), 'wrong direction');
        assert.ok(!mv.usable(3), 'a motor that went the wrong way is not used again');

        w = world(); mv = mover(w); await mv.probe();
        p = mv.hold(0, PLUS); await w.sleep(250); w.run = { m: 1, dir: PLUS };     // the driver's own memory button, say
        assert.ok(['another motor runs', 'motor not running'].indexOf(await p) >= 0);
    }
    console.log('ok   safety: seat switch, rolling, silence, end stop, wrong direction, another motor all stop it');

    // 5. goTo: one motor after another, to within 8 counts; memories
    {
        const w = world();
        const mv = mover(w); await mv.probe();
        const why = await mv.goTo({ 0: 0x8000 + 50, 1: 0x8000 - 200, 2: 0x8000 + 60 });
        assert.strictEqual(why, 'done');
        assert.ok(Math.abs(w.pos[0] - (0x8000 + 50)) <= CLOSE + 2, 'forward/back reached: ' + (w.pos[0] - 0x8000));
        assert.ok(Math.abs(w.pos[1] - (0x8000 - 200)) <= CLOSE + 2, 'height reached: ' + (w.pos[1] - 0x8000));
        assert.ok(w.pos[2] <= 0x8000 + 52 - EDGE + 2, 'a target past the end stop is kept inside it');
        assert.strictEqual(w.run, null);
    }
    {
        // 0.5.5, Nathan's car: back and forth in small pieces, and still beside his position. A seat that moves fast,
        // answers slowly and runs on after STOP: it gets there with at most one correction, never a chain of reversals
        const w = world({ rate: 250, latency: 70, runOn: 120 });
        const mv = mover(w); await mv.probe();
        const starts = () => w.sent.filter((x) => x[1] === 0x2E && x[2] === 0xD7 && x[3] === 0x08 && x[5] !== 0).map((x) => x[5]);
        const home = w.pos[0];
        for (let round = 0; round < 4; round++) {
            const n0 = starts().length;
            assert.strictEqual(await mv.goTo({ 0: home - 100 }), 'done');
            assert.strictEqual(await mv.goTo({ 0: home }), 'done');
            const runs = starts().slice(n0);
            assert.ok(runs.length <= 4, 'round ' + round + ': ' + runs.length + ' runs ' + runs.join(','));
            const off = Math.abs(w.pos[0] - home);
            assert.ok(round === 0 || off <= 25, 'round ' + round + ': ' + Math.round(off) + ' counts off home');
        }
        assert.ok(Math.abs(w.pos[0] - home) <= 25, 'ends at home: ' + Math.round(w.pos[0] - home));
    }
    console.log('ok   goTo: motors one after another, within 8 counts, kept inside the end stops; fast seat: no back and forth');

    // 6. heating: set, sent again every minute, the car's own button wins, off when not READY
    {
        const w = world();
        const h = new SeatHeat(w.link, { now: w.now, log: quiet });
        h.set('driver', 2, 0);
        await h.tick(true);
        assert.strictEqual(w.heat, 2);
        await w.sleep(RESEND_MS + 10); await h.tick(true);
        assert.ok(w.t - w.heatAt < 1000 && w.heat === 2, 'sent again after a minute');
        await w.sleep(10000); w.heat = 0;                   // the driver presses the car's button: off
        await w.sleep(RESEND_MS); await h.tick(true);
        assert.strictEqual(h.level('driver'), 0, 'the car\'s own button: left to it');
        assert.ok(/button/.test(h.status.driver));
        h.set('driver', 3, 0); await h.tick(true); assert.strictEqual(w.heat, 3);
        await h.tick(false);
        assert.strictEqual(w.heat, 0, 'not READY: off');
        h.set('passenger', 1, 1); await h.tick(true);
        await w.sleep(61000); await h.tick(true);
        assert.strictEqual(h.level('passenger'), 0, 'time is up');
        const w2 = world(); w2.refuseHeat = true;
        const h2 = new SeatHeat(w2.link, { now: w2.now, log: quiet });
        h2.set('driver', 1, 0);
        for (let i = 0; i < 3; i++) { await h2.tick(true); await w2.sleep(1100); }
        assert.strictEqual(h2.level('driver'), 0, 'refused three times: given up');
    }
    {
        // 0.6.3, Nathan: stepping down through this app was slow; the first press now hands the seat back to the car
        const w = world(); w.button = 0;
        const h = new SeatHeat(w.link, { now: w.now, log: quiet });
        h.set('driver', 3, 15, 'auto');
        await h.tick(true); await h.tick(true);
        assert.strictEqual(w.heat, 3);
        w.button = 1; await w.sleep(250); await h.tick(true);
        assert.strictEqual(h.level('driver'), 0, 'one press: this app lets go');
        assert.strictEqual(w.heat, 0);
        assert.ok(/button/.test(h.status.driver), h.status.driver);
        const n = w.sent.length;
        w.button = 0; await w.sleep(1000); await h.tick(true); w.button = 1; await h.tick(true);
        assert.strictEqual(w.sent.length, n, 'from then on the button is the car\'s: nothing asked or sent');
        // a seat whose module reports no button (2): heating goes on as before
        const w2 = world(); w2.button = 2;
        const h2 = new SeatHeat(w2.link, { now: w2.now, log: quiet });
        h2.set('driver', 2, 0); await h2.tick(true); await w2.sleep(1000); await h2.tick(true);
        assert.strictEqual(h2.level('driver'), 2);
    }
    console.log('ok   heating: level set and kept, the car\'s button wins (first press hands the seat back), off out of READY or when time is up');

    // 7. easy exit (0.5.3): door open after a drive -> back; brake or start -> forward; waits instead of losing it
    {
        assert.strictEqual(driverDoorOpen({ statusDoorSwitchDRD: 'TUER_OFFEN' }), true);
        assert.strictEqual(driverDoorOpen({ statusDoorSwitchDRD: 0 }), false);
        assert.strictEqual(driverDoorOpen({}), null);
        const w = world();
        const mv = mover(w); await mv.probe();
        let enabled = true, driven = false;
        const ex = new EasyExit(mv, { enabled: () => enabled, cm: () => 5, now: w.now, log: quiet, afterDrive: () => driven });
        const home = w.pos[0];
        ex.brake(0);
        ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'opening the door to get in does nothing');
        driven = true;
        ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        assert.ok(Math.abs(home - w.pos[0] - 5 * COUNTS_PER_CM) <= CLOSE + 2, 'about 5 cm back: ' + (home - w.pos[0]));
        ex.brake(1); ex.brake(0); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'a tap seen in one reading is enough (0.5.8)');
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2, 'back home: ' + (w.pos[0] - home));
        // moved by hand
        ex.brake(0); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        w.pos[0] -= 60;
        ex.brake(2); await w.sleep(150); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
        assert.ok(/by hand/.test(ex.status));
        // the brake as enum names
        ex.brake('NICHT_BETAETIGT'); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        ex.brake('SIGNAL_UNGUELTIG'); await w.sleep(300); await ex.tick();
        assert.strictEqual(ex.state, 'out', 'an invalid value is not a press');
        ex.brake('BETAETIGT'); await w.sleep(150); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'a named press brings it back');
        // the car started again (no brake seen): forward
        ex.brake(0); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        ex.condition(12, 10); ex.condition(5, 12); await w.sleep(300); await ex.tick();
        assert.strictEqual(ex.state, 'out', 'switching off is not a start');
        ex.condition(8, 5); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'started: forward');
        assert.ok(/start: .*|back in your position/.test(ex.status), ex.status);
        // a foot still on the brake when the seat goes back: it must come off first
        ex.brake(1); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        ex.brake(1); await w.sleep(300); await ex.tick();
        assert.strictEqual(ex.state, 'out', 'the foot that was already there is not a press');
        ex.brake(0); await ex.tick(); ex.brake(1); await w.sleep(150); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'off and on again: forward');
        // switched off: nothing
        enabled = false; ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
    }
    {
        // a door opening waits for the seat module check and the standstill (0.5.2 lost it)
        const w = world();
        let still = false;
        const mv = mover(w, () => still);
        const ex = new EasyExit(mv, { enabled: () => true, cm: () => 5, now: w.now, log: quiet, prepare: () => mv.probe() });
        const home = w.pos[0];
        ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
        assert.ok(mv.usable(0), 'the seat module was checked for it');
        await w.sleep(2000); still = true; await ex.tick();
        assert.strictEqual(ex.state, 'out', 'standing still 2 s later: it still goes back');
        // too late: dropped with a reason
        still = false; ex.brake(0); ex.brake(1); await w.sleep(150); await ex.tick(); await w.sleep(21000); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        assert.ok(/could not come forward/.test(ex.status), ex.status);
        still = true; ex.brake(0); ex.brake(1); await w.sleep(150); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'braking again works');
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2);
    }
    {
        // saved: a restart of the head unit while parked does not leave the seat back
        const w = world();
        const mv = mover(w); await mv.probe();
        let saved = null;
        const store = { load: () => saved, save: (v) => { saved = v; } };
        const ex = new EasyExit(mv, { enabled: () => true, cm: () => 5, now: w.now, log: quiet, store });
        const home = w.pos[0];
        ex.door(false); ex.door(true); await ex.tick();
        assert.ok(saved && saved.home === home, 'saved where the seat was');
        const mv2 = mover(w);
        const ex2 = new EasyExit(mv2, { enabled: () => true, cm: () => 5, now: w.now, log: quiet, store, prepare: () => mv2.probe() });
        assert.strictEqual(ex2.state, 'out');
        ex2.brake(0); ex2.brake(1); await w.sleep(150); await ex2.tick();
        assert.strictEqual(ex2.state, 'idle');
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2, 'back home after the restart');
        assert.ok(saved && saved.home === undefined && saved.lastHome === home, 'only the last home is kept: ' + JSON.stringify(saved));
    }
    console.log('ok   easy exit: door after a drive -> back, brake or start -> forward, waits, saved, by hand -> stays');

    // 8. the cold start: OFF -> READY, colder than the threshold -> heated for the set minutes
    {
        const w = world();
        const vals = { auto: true, threshold: 8, driver: true, passenger: false, level: 2, passengerThreshold: null, passengerLevel: 0, autoMinutes: 15 };
        const settings = { get: (k) => vals[k], set: (k, v) => { vals[k] = v; } };
        let armed = false;
        const c = createComfort({ settings, log: quiet, replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => armed, save: (v) => { armed = v; } },
            memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        c.observeCondition(2); c.observeCondition(10);
        c.observeTemperature(2 * (3 + 40));                 // 3 C
        await w.sleep(300); await c.tick();
        await w.sleep(1100); await c.tick();
        assert.strictEqual(w.heat, 2, 'the driver\'s seat heats at level 2');
        assert.ok(/heating driver for 15 min/.test(c.snapshot().coldResult), c.snapshot().coldResult);
        c.observeCondition(2); await w.sleep(1100); await c.tick();      // switched off: the heating goes off with it
        assert.strictEqual(w.heat, 0);
        c.observeCondition(10);                                 // a second start the same way, but warm now
        c.observeTemperature(2 * (12 + 40)); await w.sleep(300); await c.tick();
        assert.ok(/not colder/.test(c.snapshot().coldResult));
        // 0.5.1, Nathan's case: in READY, 9 C outside, the threshold put from 8 to 10: it heats now, not only at the next start
        w.heat = 0;
        c.observeTemperature(2 * (9 + 40)); await w.sleep(300); await c.tick();
        assert.ok(/not colder/.test(c.snapshot().coldResult), 'at 8: no');
        vals.threshold = 10; c.settingsChanged('threshold');
        await w.sleep(300); await c.tick(); await w.sleep(1100); await c.tick();
        assert.strictEqual(w.heat, 2, 'set to 10 at 9 C: the driver\'s seat heats');
        // the temperature is asked for while the rule waits, and an hour-old reading still counts
        vals.threshold = 12; c.settingsChanged('threshold');
        assert.ok(/no seat to heat/.test(c.snapshot().coldResult), 'already heating: not again');
        // memories through comfort
        c.observeSpeed(0);
        assert.strictEqual(await c.saveSlot('driver', 0), true);
        w.pos[0] -= 80;
        assert.strictEqual(await c.recallSlot('driver', 0), 'done');
        assert.strictEqual(await c.recallSlot('driver', 2), 'nothing saved there');
        assert.deepStrictEqual(c.slots('driver'), [true, false, false]);
    }
    {
        // 0.5.3, Nathan's way: READY, stopped (speed sent long ago), door open (the Move page never opened), the car
        // switches itself off; later the brake with the car still off -> the seat comes back
        const w = world();
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const settings = { get: (k) => vals[k], set: (k, v) => { vals[k] = v; } };
        let mem = {};
        const c = createComfort({ settings, log: quiet, replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} },
            memory: { load: () => mem, save: (m) => { mem = JSON.parse(JSON.stringify(m)); } }, now: w.now, sleep: w.sleep });
        const home = w.pos[0];
        c.observeCondition(10); c.observeSpeed(0); c.observeBrake(0); c.observeDoor(false);
        for (let i = 0; i < 4; i++) { await w.sleep(300); await c.tick(); }
        await w.sleep(10000);                                    // the speed is not sent again while it stays 0
        c.observeDoor(true);
        for (let i = 0; i < 4; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'out', JSON.stringify(c.snapshot().exit));
        assert.ok(home - w.pos[0] >= 5 * COUNTS_PER_CM - CLOSE - 2);
        assert.ok(mem.exit && mem.exit.home === home, 'saved');
        c.observeCondition(12); c.observeCondition(5); c.observeDoor(false);
        for (let i = 0; i < 4; i++) { await w.sleep(15000); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'out', 'released brake: stays back');
        assert.ok(/released, 0\.0 bar/.test(c.snapshot().exit.brake), c.snapshot().exit.brake);
        // 0.6.2: two minutes after the door was shut nothing asks the car anything (the 12 V battery)
        for (let i = 0; i < 5; i++) { await w.sleep(15000); await c.tick(); }
        const quietFrom = w.sent.length;
        for (let i = 0; i < 20; i++) { await w.sleep(5000); await c.tick(); }
        assert.strictEqual(w.sent.length, quietFrom, 'parked: no diagnostic requests: ' + JSON.stringify(w.sent.slice(quietFrom, quietFrom + 4)));
        c.observeDoor(true); await w.sleep(250); await c.tick();  // getting back in: the brake is watched again
        c.observeBrake(1);                                       // statusBrakingDriver is ignored while the DSC answers
        w.brakeBar = 25; w.pedalMm = 30;                         // the foot on the brake, the car still off
        for (let i = 0; i < 3; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'idle', JSON.stringify(c.snapshot().exit));
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2, 'back home: ' + (w.pos[0] - home));
        assert.ok(mem.exit && mem.exit.home === undefined && mem.exit.lastHome === home, 'only the last home is kept');
        // getting in (the car was not driven in the last minute): the door does nothing
        w.brakeBar = 0; w.pedalMm = 12; c.observeBrake(0); c.observeDoor(false); c.observeDoor(true);
        for (let i = 0; i < 3; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'idle');
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2);
    }
    {
        // the DSC's readings, and what happens when it does not answer
        assert.strictEqual(pressureOf(0xDBE5, [0, 30, 0, 50]), 5);
        assert.strictEqual(pressureOf(0xDB29, [0x7F, 0xFF]), null);
        assert.strictEqual(travelOf([0x0B, 0xB8]), 30);
        const w = world();
        const d = new DscBrake(w.link, { now: w.now });
        d.restMm = 12;
        assert.strictEqual(await d.poll(), false);
        w.brakeBar = 4; assert.strictEqual(await d.poll(), true, '4 bar: pressed');
        w.brakeBar = 0; w.pedalMm = 17; assert.strictEqual(await d.poll(), true, 'the pedal 5 mm down: pressed');
        w.pedalMm = 12; assert.strictEqual(await d.poll(), false);
        w.dscSilent = true;
        for (let i = 0; i < 4; i++) await d.poll();
        await w.sleep(1100);
        assert.strictEqual(d.pressed(), null);
        assert.ok(/no answer/.test(d.text()), d.text());
        const before = w.sent.length; await d.poll();
        assert.strictEqual(w.sent.length, before + 1, 'silent: one read a poll (a tap must not fall between)');
        w.dscSilent = false; w.brakeBar = 20;
        assert.strictEqual(await d.poll(), true, 'answers again with the press');
    }
    {
        // the DSC silent (car off, say): statusBrakingDriver still counts, and the start brings it back too
        const w = world(); w.dscSilent = true;
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const settings = { get: (k) => vals[k], set: (k, v) => { vals[k] = v; } };
        const c = createComfort({ settings, log: quiet, replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} },
            memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        const home = w.pos[0];
        c.observeCondition(10); c.observeSpeed(0); c.observeDoor(false);
        for (let i = 0; i < 3; i++) { await w.sleep(300); await c.tick(); }
        c.observeDoor(true);
        for (let i = 0; i < 6; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'out', JSON.stringify(c.snapshot().exit));
        c.observeCondition(12); c.observeCondition(5);
        c.observeBrake(0); await w.sleep(250); await c.tick();
        c.observeBrake(1);
        for (let i = 0; i < 3; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'idle', 'the signal brought it back: ' + JSON.stringify(c.snapshot().exit));
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2);
    }
    for (const [label, feed] of [
        ['speed as { value: string } with a little noise', (c) => c.observeSpeed({ value: '3' })],
        ['speed never seen, selector in P', (c) => c.observeGear('P')],
        ['speed never seen, selector as a number (1 = P)', (c) => c.observeGear(1)]]) {
        // 0.5.6, Nathan: arrives, P, foot off the brake (or not), door open: nothing happened (standing still not known)
        const w = world();
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const settings = { get: (k) => vals[k], set: (k, v) => { vals[k] = v; } };
        const c = createComfort({ settings, log: quiet, replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} },
            memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        const home = w.pos[0];
        c.observeCondition(10); c.observeDoor(false); feed(c);
        for (let i = 0; i < 3; i++) { await w.sleep(300); await c.tick(); }
        assert.ok(c.snapshot().standstill, label + ': standing still');
        w.brakeBar = 20;                                         // the foot still on the brake
        c.observeDoor(true);
        for (let i = 0; i < 6; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'out', label + ': ' + JSON.stringify(c.snapshot().exit));
        assert.ok(home - w.pos[0] >= 5 * COUNTS_PER_CM - CLOSE - 2, label + ': went back');
        for (let i = 0; i < 3; i++) { await w.sleep(250); await c.tick(); }
        assert.strictEqual(c.snapshot().exit.state, 'out', label + ': the foot that was on the brake is not a press');
    }
    {
        // a real speed is still a reason not to move
        const w = world();
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const c = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: quiet,
            replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} }, memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        c.observeCondition(10); c.observeSpeed(5 * 64); c.observeGear('D');
        assert.strictEqual(c.standstill(), false, '5 km/h in D: moving');
    }
    {
        // 0.5.7, the car's log of 2 Dec 20:18-20:19: out at the door, back in within the minute, the brake brought the
        // seat forward, and 6 s later it went back again (the opening to get in had been kept). Seat timed as the car's:
        // ~23 counts a second, each answer ~0.4 s
        const w = world({ rate: 23, latency: 400, runOn: 150 });
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const c = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: quiet,
            replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} }, memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        const home = w.pos[0];
        const moves = () => w.sent.filter((x) => x[1] === 0x2E && x[2] === 0xD7 && x[3] === 0x08 && x[5] !== 0).length;
        const ticks = async (n, ms) => { for (let i = 0; i < n; i++) { await w.sleep(ms || 250); await c.tick(); } };
        c.observeCondition(10); c.observeGear('P'); c.observeDoor(false);
        await ticks(4, 400);
        c.observeDoor(true); await ticks(12);
        assert.strictEqual(c.snapshot().exit.state, 'out');
        assert.ok(Math.abs(home - 100 - w.pos[0]) <= 30, 'out about 5 cm: ' + Math.round(home - w.pos[0]));
        const afterOut = moves();
        assert.strictEqual(afterOut, 1, 'one run back, no correction on the way out');
        c.observeCondition(12); c.observeCondition(5); c.observeGear('P');
        await ticks(4); c.observeDoor(false);                   // out, door shut
        await ticks(40);                                         // ~10 s later: back in
        c.observeDoor(true); await ticks(4);
        assert.strictEqual(moves(), afterOut, 'opening the door to get in moves nothing');
        w.brakeBar = 20; await ticks(16);
        assert.strictEqual(c.snapshot().exit.state, 'idle');
        assert.ok(Math.abs(w.pos[0] - home) <= 15, 'forward to within 15 counts: ' + Math.round(w.pos[0] - home));
        const afterIn = moves();
        w.brakeBar = 0; await ticks(60);                         // 15 s: nothing sends it back
        c.observeDoor(false); await ticks(8);
        assert.strictEqual(moves(), afterIn, 'not sent back again');
    }
    {
        // 0.5.8: the car switching itself off after the door opened sends the gear and speed as invalid; that made the
        // car "moving or unknown", so the seat waited long, or stopped on the way and then ignored the brake
        const w = world({ rate: 23, latency: 400, runOn: 150 });
        const vals = { auto: false, easyExit: true, easyExitCm: 5 };
        const logs = [];
        const c = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
            replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} }, memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        const home = w.pos[0];
        const ticks = async (n, ms) => { for (let i = 0; i < n; i++) { await w.sleep(ms || 250); await c.tick(); } };
        c.observeCondition(10); c.observeGear('P'); c.observeSpeed(0); c.observeDoor(false);
        await ticks(6, 400);
        const t0 = w.now();
        w.firstRunAt = undefined;
        c.observeDoor(true);
        await ticks(1);
        c.observeCondition(12); c.observeGear('SIGNAL_UNGUELTIG'); c.observeSpeed(65535);   // switching off
        await ticks(2);
        c.observeCondition(5);
        assert.ok(c.standstill(), 'still standing still with invalid gear and speed');
        for (let i = 0; i < 40 && c.snapshot().exit.state !== 'out'; i++) await ticks(1);
        const started = w.firstRunAt === undefined ? null : w.firstRunAt - t0;
        assert.strictEqual(c.snapshot().exit.state, 'out', JSON.stringify(c.snapshot().exit));
        assert.ok(started !== null && started < 3500, 'starts moving within 3.5 s of the door (car-like answers): ' + started + ' ms');
        // the DSC silent a while (car asleep), then one tap answers
        w.dscSilent = true; await ticks(40);
        w.dscSilent = false; w.brakeBar = 15; await ticks(1); w.brakeBar = 0;
        await ticks(20);
        assert.strictEqual(c.snapshot().exit.state, 'idle', 'a single tap after a silent DSC brings it forward: ' + JSON.stringify(c.snapshot().exit));
        assert.ok(Math.abs(w.pos[0] - home) <= 15, 'home: ' + Math.round(w.pos[0] - home));
        assert.ok(logs.some((m) => /easy exit: brake pressed/.test(m)) && logs.some((m) => /easy exit: going back/.test(m)), 'the log tells the story');
    }
    {
        // 0.5.9, Nathan: "sometimes it gets stuck, sometimes it goes on too long". A seat timed as the car's (each answer
        // ~0.4 s, a look up to ~1.9 s)
        const w = world({ rate: 23, latency: 400, runOn: 150 });
        const vals = { auto: false, easyExit: false };
        const c = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: quiet,
            replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => w.diag, marker: { load: () => false, save() {} }, memory: { load: () => ({}), save() {} }, now: w.now, sleep: w.sleep });
        c.observeCondition(5);
        const starts = () => w.sent.filter((x) => x[1] === 0x2E && x[2] === 0xD7 && x[3] === 0x08 && x[5] !== 0).length;
        const until = async (cond, max) => { const t0 = w.t; while (!cond() && w.t - t0 < max) await new Promise((r) => setImmediate(r)); };
        // first hold: the module is checked, then it moves; let go after ~1 s of moving: the STOP goes out at once
        let p = c.hold('driver', 0, PLUS);
        await until(() => w.run !== null, 20000);
        const startedAt = w.t;
        await until(() => w.t - startedAt >= 1000, 5000);
        const letGo = w.t, posAtLetGo = w.pos[0];
        c.release('driver');
        await until(() => w.run === null, 5000);
        assert.ok(w.t - letGo <= 900, 'the motor stops within 0.9 s of letting go: ' + (w.t - letGo) + ' ms');
        assert.strictEqual(await p, 'released');
        assert.ok(w.pos[0] - posAtLetGo <= 23 * 1.1, 'ran on at most ~1 s worth: ' + Math.round(w.pos[0] - posAtLetGo));
        // 30 s later: no new check of both seats first, it moves at once
        await w.sleep(30000);
        const n0 = w.sent.length;
        p = c.hold('driver', 0, MINUS);
        await until(() => w.run !== null, 20000);
        const reads = w.sent.slice(n0).filter((x) => x[1] === 0x22 && x[0] === 0x6E).length;
        assert.strictEqual(reads, 0, 'the passenger seat is not asked before the driver\'s seat moves');
        c.release('driver'); await p;
        // a finger lifted before the move began (while the module is checked): it never starts
        const fresh = world({ rate: 23, latency: 400, runOn: 150 });
        const c2 = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: quiet,
            replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
            makeDiag: async () => fresh.diag, marker: { load: () => false, save() {} }, memory: { load: () => ({}), save() {} }, now: fresh.now, sleep: fresh.sleep });
        c2.observeCondition(5);
        const p2 = c2.hold('driver', 0, PLUS);
        c2.release('driver');
        assert.strictEqual(await p2, 'released');
        assert.strictEqual(fresh.sent.filter((x) => x[1] === 0x2E && x[5] !== 0).length, 0, 'let go before it began: it never moves');
    }
    {
        // 0.6.4, Nathan: after more than a few minutes away the seat did not come back. The head unit sleeps and starts
        // again as he gets in: the start or the brake came before Bier Comfort had its diagnostic link
        for (const [label, diagFails, first, at] of [
            ['already READY when the app comes up', 0, (c) => { c.observeCondition(10); c.observeGear('P'); }, {}],
            ['started before the link was up', 1, (c) => { c.observeCondition(5); c.observeGear('P'); c.observeDoor(true); }, { 4: (c) => c.observeCondition(10) }],
            ['link not up on the first try, brake held 6 s', 1, (c) => { c.observeCondition(5); c.observeGear('P'); c.observeDoor(true); },
                { 8: (c, w) => { w.brakeBar = 20; }, 32: (c, w) => { w.brakeBar = 0; } }]]) {
            const w = world({ rate: 23, latency: 400, runOn: 150 });
            const home = w.pos[0];
            const mem = { exit: { home, outAt: home - 100, at: w.now() } };
            w.pos[0] -= 100;
            let tries = 0;
            const vals = { auto: false, easyExit: true, easyExitCm: 5 };
            const c = createComfort({ settings: { get: (k) => vals[k], set() {} }, log: quiet,
                replyTo: require(path.join(__dirname, '../../projects/sound-drive/kit/runtime/diag')).replyTo,
                makeDiag: async () => { if (tries++ < diagFails) throw new Error('not up yet'); return w.diag; },
                marker: { load: () => false, save() {} }, memory: { load: () => JSON.parse(JSON.stringify(mem)), save() {} }, now: w.now, sleep: w.sleep });
            first(c);
            for (let i = 0; i < 160; i++) { await w.sleep(250); await c.tick(); if (at[i]) at[i](c, w); }
            assert.ok(Math.abs(w.pos[0] - home) <= 15, label + ': back, ' + Math.round(w.pos[0] - home) + ' off; ' + c.snapshot().exit.status);
        }
    }
    console.log('ok   comfort: cold-start heating as Bier Heat\'s rule, memories saved and recalled');
})().catch((e) => { console.error(e); process.exit(1); });
