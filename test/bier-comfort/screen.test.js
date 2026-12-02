'use strict';
// Bier Comfort's screen, recorded as in the car: every page draws, its buttons stay on the page, a hold on a motor
// button starts a move and the finger's release (or sliding off) ends it. From the repo root:
// node test/bier-comfort/screen.test.js [folder for pictures]
const assert = require('assert');
const fs = require('fs');
const zlib = require('zlib');
const Module = require('module');
const path = require('path');
const KIT = path.join(__dirname, '../../projects/sound-drive/kit/runtime');
const resolve = Module._resolveFilename, load = Module._load;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    return resolve.call(this, req, ...rest);
};
let app;
Module._load = function (req) { if (req === './kit/mgu') return { run: (a) => { app = a; }, Settings: { writeWhole() {} } }; return load.apply(this, arguments); };
require('../../projects/sound-drive/apps/scaune_calde_ro/main.js');
const { Canvas } = require(path.join(KIT, 'canvas'));
const record = require(path.join(KIT, 'record'));
const spec = require('../../projects/sound-drive/apps/scaune_calde_ro/app.json');
assert.strictEqual(spec.title, 'Bier Comfort');

const values = {}; spec.settings.forEach((s) => { values[s.key] = s.default; });
const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; }, onChange() {} };
const calls = [];
const motors = [0, 1, 2, 3, 4].map((m) => ({ m, fitted: m !== 3, usable: m !== 3, why: m === 3 ? 'not fitted' : '' }));
const seat = { checked: true, ok: true, reason: '', motors, busy: false, lastStop: '', slots: [true, false, false], heat: 2, heatStatus: 'level 2' };
const snap = { outdoor: 4.5, ready: true, standstill: true, condition: 10, coldResult: 'waiting for a cold start', linkError: '',
    driver: seat, passenger: Object.assign({}, seat, { heat: 0, heatStatus: '' }), exit: { state: 'idle', status: '', door: false },
    answers: { 'driver D7 04': '62 D7 04 01 ...' } };
let resolveHold = null;
const background = {
    snapshot: () => snap,
    hold: (side, m, dir) => { calls.push(['hold', side, m, dir]); return new Promise((r) => { resolveHold = r; }); },
    release: (side) => { calls.push(['release', side]); if (resolveHold) { resolveHold('released'); resolveHold = null; } },
    stopAll: (why) => calls.push(['stopAll', why]), probe: (f) => { calls.push(['probe', f]); return Promise.resolve(true); },
    saveSlot: (s, i) => { calls.push(['save', s, i]); return Promise.resolve(true); },
    recallSlot: (s, i) => { calls.push(['recall', s, i]); return Promise.resolve('done'); },
    heatNow: (s, l) => { calls.push(['heat', s, l]); return Promise.resolve(''); },
};

let draw, targets = {}, recorded, touch = null;
const ctx = { app: { on() {} }, settings, background, log: { error: assert.fail, warn() {}, info() {} }, theme: () => ({}),
    ui: { onClick() {}, image: async (n, cv) => { recorded = cv; } }, onTouch: (f) => { touch = f; },
    hideButton() {}, loop: (n, fps, f) => { draw = f; },
    canvas: (w, h) => { const c = new record.Recorder(w, h); c.own = true; targets = {};
        c.target = (x, y, tw, th, run, key) => { targets[key] = { run, x, y, w: tw, h: th }; return c; }; return c; } };
app.start(ctx);
const out = process.argv[2];
function png(name) {
    if (!out) return;
    const shot = new Canvas(recorded.w, recorded.h); record.play(recorded.words(), shot);
    const w = recorded.w, h = recorded.h, raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) Buffer.from(shot.d.buffer, shot.d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const b = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(b) >>> 0); return Buffer.concat([l, b, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const redraw = async () => { await draw(); };
const tap = async (key) => { await redraw(); assert.ok(targets[key], 'no target ' + key + ' (have ' + Object.keys(targets).join(' ') + ')'); targets[key].run(); await redraw(); };
const onScreen = () => Object.keys(targets).forEach((k) => { const t = targets[k]; assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= 1600 && t.y + t.h <= 540, 'off screen ' + k + ' ' + JSON.stringify(t)); });

(async () => {
    await redraw(); png('comfort-move'); onScreen();
    assert.ok(typeof touch === 'function', 'hold to move takes the touch');
    // hold the driver's "Back" button: a hold, then the release ends it
    const hit = (m, dir) => { // the motor buttons are drawn at x0 + 300 (minus) / 520 (plus), rows of 58 from y0 + 16
        for (let y = 120; y < 520; y += 4) for (let x = 200; x < 1100; x += 8) {
            if (touch(1, x, y)) { touch(3, x, y); calls.length = 0; return [x, y]; }
        }
        return null;
    };
    const at = hit();
    assert.ok(at, 'a motor button takes a touch');
    await new Promise((r) => setImmediate(r));          // that probe's move has ended
    calls.length = 0;
    assert.strictEqual(touch(1, at[0], at[1]), true);
    assert.deepStrictEqual(calls[0].slice(0, 2), ['hold', 'driver']);
    touch(2, at[0] + 2, at[1]);
    assert.strictEqual(calls.length, 1, 'a small slide on the button keeps it');
    touch(2, at[0], at[1] + 300);
    assert.deepStrictEqual(calls[1], ['release', 'driver'], 'sliding off the button ends the move');
    touch(3, at[0], at[1] + 300);
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(touch(1, 1500, 100), false, 'a touch elsewhere is left to the kit');
    await tap('stop');
    assert.deepStrictEqual(calls.pop(), ['stopAll', 'STOP pressed']);
    await tap('save_1'); assert.deepStrictEqual(calls.pop(), ['save', 'driver', 1]);
    await tap('recall_0'); assert.deepStrictEqual(calls.pop(), ['recall', 'driver', 0]);
    await tap('side_passenger'); await tap('recall_0'); assert.deepStrictEqual(calls.pop(), ['recall', 'passenger', 0]);
    for (const p of ['heat', 'cold', 'exit', 'check']) { await tap('rail_' + p); png('comfort-' + p); onScreen(); }
    await tap('rail_heat'); await tap('now_driver_3'); assert.deepStrictEqual(calls.pop(), ['heat', 'driver', 3]);
    await tap('now_passenger_0'); assert.deepStrictEqual(calls.pop(), ['heat', 'passenger', 0]);
    await tap('rail_exit'); await tap('exit_on'); assert.strictEqual(values.easyExit, true);
    await tap('exit_cm_plus'); assert.strictEqual(values.easyExitCm, 8);
    await tap('rail_cold'); await tap('minutes_plus'); assert.strictEqual(values.autoMinutes, 20);
    await tap('temp_driver_minus'); assert.strictEqual(values.threshold, 7);
    // a seat module that does not answer: no motor buttons, a way to check again
    snap.driver = Object.assign({}, seat, { ok: false, reason: 'the seat module did not answer' });
    await tap('rail_move'); await tap('side_driver');
    assert.ok(targets.probe, 'check again'); await tap('probe'); assert.deepStrictEqual(calls.pop(), ['probe', true]);
    console.log('ok   Bier Comfort screen: pages draw on the page, hold / slide off / release, STOP, memories, heating, exit, cold start');
})().catch((e) => { console.error(e); process.exit(1); });
