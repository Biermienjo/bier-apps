'use strict';
// Bier Comfort (0.5.0, was Bier Heat): moving, heating and easy exit against a stand-in seat module on a virtual clock.
// From the repo root: node test/bier-comfort/bier-comfort.test.js
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '../../projects/sound-drive/apps/scaune_calde_ro');
const { allowedWrite, allowedRead, createLink } = require(APP + '/seat_link');
const { SeatMover, PLUS, MINUS, EDGE, CLOSE } = require(APP + '/seat_mover');
const { SeatHeat, RESEND_MS } = require(APP + '/seat_heat');
const { EasyExit, driverDoorOpen, COUNTS_PER_CM } = require(APP + '/easy_exit');
const { createComfort } = require(APP + '/comfort');

// ---- a virtual clock and a stand-in seat module (the facts in seat_mover.js / seat_heat.js) ----
function world(opts) {
    const o = Object.assign({ fitted: [1, 1, 1, 1, 1, 0, 0, 0], plus: [0x8000 + 520, 0x8000 + 118, 0x8000 + 52, 0x8000 + 100, 0x8000 + 132],
        minus: [0x8000 - 18, 0x8000 - 360, 0x8000 - 1450, 0x8000 - 110, 0x8000 - 112], rate: 40 }, opts || {});
    const w = { t: 0, sent: [], silent: false, inverted: false, switches: 0, init: 1, heat: 0, heatAt: 0, refuseHeat: false };
    w.pos = [0x8000 + 200, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000, 0x8000];
    w.run = null;                    // { m, dir }
    const advance = (ms) => {
        if (w.run) {
            const d = (w.inverted ? -1 : 1) * (w.run.dir === PLUS ? 1 : -1) * o.rate * ms / 1000;
            w.pos[w.run.m] += d;
            // the module's own protection: never past the mechanical ends (+ 15 beyond the learned ones)
            w.pos[w.run.m] = Math.max(o.minus[w.run.m] - 15, Math.min(o.plus[w.run.m] + 15, w.pos[w.run.m]));
        }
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
            advance(20);
            if (w.silent) { advance(timeoutMs); return Promise.resolve(null); }
            const did = data[0] * 256 + data[1];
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
                reply = body ? [0x62, data[0], data[1]].concat(body) : [0x7F, 0x22, 0x31];
            } else if (sid === 0x2E && did === 0xD708) {
                const [m, act] = data.slice(2);
                if (act === 0) { if (w.run && w.run.m === m) w.run = null; } else w.run = { m, dir: act };   // one motor at a time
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
    {
        const w = world();
        assert.strictEqual(await w.link.write('driver', [0xD7, 0x19, 0]), false);
        assert.strictEqual(w.sent.length, 0, 'a blocked write never reaches the car');
    }
    console.log('ok   gate: only D708 moves and D714 levels 0-3, only to 0x6D / 0x6E');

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
    console.log('ok   goTo: motors one after another, within 8 counts, kept inside the end stops');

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
        for (let i = 0; i < 3; i++) await h2.tick(true);
        assert.strictEqual(h2.level('driver'), 0, 'refused three times: given up');
    }
    console.log('ok   heating: level set and kept, the car\'s button wins, off out of READY or when time is up');

    // 7. easy exit: door open -> back; brake -> forward; moved by hand in between -> stays
    {
        assert.strictEqual(driverDoorOpen({ statusDoorSwitchDRD: 'TUER_OFFEN' }), true);
        assert.strictEqual(driverDoorOpen({ statusDoorSwitchDRD: 0 }), false);
        assert.strictEqual(driverDoorOpen({}), null);
        const w = world();
        const mv = mover(w); await mv.probe();
        let enabled = true;
        const ex = new EasyExit(mv, { enabled: () => enabled, cm: () => 5, now: w.now, log: quiet });
        const home = w.pos[0];
        ex.brake(0);
        ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'a door already open when the app started does nothing');
        ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        assert.ok(Math.abs(home - w.pos[0] - 5 * COUNTS_PER_CM) <= CLOSE + 2, 'about 5 cm back: ' + (home - w.pos[0]));
        ex.brake(1); await ex.tick();
        assert.strictEqual(ex.state, 'out', 'one brake reading is not enough');
        await w.sleep(300); ex.brake(1); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
        assert.ok(Math.abs(w.pos[0] - home) <= CLOSE + 2, 'back home: ' + (w.pos[0] - home));
        // moved by hand
        ex.brake(0); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        w.pos[0] -= 60;
        await w.sleep(300); ex.brake(2); await w.sleep(300); ex.brake(2); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
        assert.ok(/by hand/.test(ex.status));
        // the brake as enum names
        ex.brake('NICHT_BETAETIGT'); ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'out');
        ex.brake('SIGNAL_UNGUELTIG'); await w.sleep(300); ex.brake('SIGNAL_UNGUELTIG'); await ex.tick();
        assert.strictEqual(ex.state, 'out', 'an invalid value is not a press');
        ex.brake('BETAETIGT'); await w.sleep(300); ex.brake('BETAETIGT'); await ex.tick();
        assert.strictEqual(ex.state, 'idle', 'a named press brings it back');
        // switched off: nothing
        enabled = false; ex.door(false); ex.door(true); await ex.tick();
        assert.strictEqual(ex.state, 'idle');
    }
    console.log('ok   easy exit: door -> back, brake -> forward, by hand -> stays, off -> nothing');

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
    console.log('ok   comfort: cold-start heating as Bier Heat\'s rule, memories saved and recalled');
})().catch((e) => { console.error(e); process.exit(1); });
