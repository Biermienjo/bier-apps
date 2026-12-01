'use strict';
// The speed card from end to end on the bench: the reader's state, then Bier Route's background with a stand-in
// reader socket, car and renderer. From the repo root: node test/waze-eta-reader/limit-app.test.js
const assert = require('assert');
const Module = require('module');
const path = require('path');
const { EventEmitter } = require('events');

const { state } = require('../../projects/sound-drive/tools/waze-eta-reader/reader');
let time = 1000;
const reader = state(() => time);
reader.setFront(true);
reader.start('limit');
const read = (kmh) => { time += 1500; reader.start('limit'); reader.result(reader.captureToken(), null, 'no-eta', null, kmh, time); return reader.snapshot().limit; };
assert.strictEqual(read(30), null, 'one frame is not enough');
assert.strictEqual(read(30).kmh, 30, 'two frames agree');
assert.strictEqual(read(null).kmh, 30, 'a frame without the sign: the limit stays for a moment');
time += 6000; reader.start('limit');
assert.strictEqual(reader.snapshot().limit, null, 'and is gone after five seconds');
console.log('ok   the reader gives a limit two frames agree on');

const asked = [];
let answer = { code: 'waiting' };
const fakeNet = { createConnection(sock, connected) {
    const s = new EventEmitter();
    s.setTimeout = () => {}; s.destroy = () => {};
    s.write = (text) => { asked.push(text.trim()); setImmediate(() => { s.emit('data', Buffer.from(JSON.stringify(answer))); s.emit('end'); }); };
    setImmediate(connected);
    return s;
} };
const layers = {}, uploads = [];
class FakeRenderer extends EventEmitter {
    connect() { setImmediate(() => this.emit('ready')); }
    image(o) { const ref = Object.keys(layers).length + 1; layers[ref] = o; return ref; }
    set() {} drop(ref) { delete layers[ref]; }
    close() { Object.keys(layers).forEach((k) => delete layers[k]); }
    pixels(ref, areas, px) { uploads.push({ ref, px: Buffer.from(px) }); return true; }
}
let app;
const resolve = Module._resolveFilename, load = Module._load;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(__dirname, '../../projects/sound-drive/kit/runtime', req.slice(6));
    return resolve.call(this, req, ...rest);
};
Module._load = function (req) {
    if (req === 'net') return fakeNet;
    if (/kit[\/\\]runtime[\/\\]mgu$|^\.\/kit\/mgu$/.test(req)) return { run: (a) => { app = a; } };
    if (req === './cluster_render_client') return { ClusterRender: FakeRenderer };
    return load.apply(this, arguments);
};
require('../../projects/sound-drive/apps/waze_eta_ro/main.js');
const spec = require('../../projects/sound-drive/apps/waze_eta_ro/app.json');
const values = {}; spec.settings.forEach((s) => { values[s.key] = s.default; });
values.limitHud = true; values.cluster = false;
const changed = [];
const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; changed.forEach((f) => f()); }, onChange: (f) => changed.push(f) };
const watched = {};
const signals = { watch: (iface, inst, hooks) => { Object.assign(watched, hooks); return Promise.resolve({ proxy: null, shutdown() {} }); } };
const events = new EventEmitter();
const bg = app.background({ app: events, settings, signals, log: { info() {}, warn() {}, error: assert.fail } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const redPixels = (px) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 190 && px[i + 1] < 90 && px[i + 2] < 90 && px[i + 3] > 200 && (i / 4) % 300 > 130) n++; return n; };
(async () => {
    await wait(20);
    answer = { code: 'confirming', limit: { kmh: 50, at: Date.now() } };
    watched.VehicleCondition({ statusConditionVehicle: 10 });
    await wait(50);
    assert.deepStrictEqual(asked.filter((c) => c !== 'cstat'), ['limit'], 'only the limit is asked for: no navigation lease');
    const last = () => uploads[uploads.length - 1];
    assert.strictEqual(Object.keys(layers).length, 1);
    assert.strictEqual(layers[last().ref].target, 'hud');
    watched.statusCarSpeed2({ speedVehicleCentreOfGravity: 43 * 64 });
    await wait(20);
    assert.strictEqual(redPixels(last().px), 0, '43 at 50: no red beside the sign');
    await wait(250);
    watched.statusCarSpeed2({ speedVehicleCentreOfGravity: 57 * 64 });
    await wait(20);
    assert.ok(redPixels(last().px) > 100, '57 at 50: the speed in red');
    console.log('ok   on the HUD: the limit with the car\'s speed, red above it, redrawn as the speed changes');
    values.cluster = true;
    asked.length = 0;
    answer = { code: 'live', eta: null, limit: null };
    settings.set('cluster', true);
    await wait(50);
    assert.ok(asked.indexOf('eta') >= 0 && asked.indexOf('limit') > asked.indexOf('eta'), 'with the arrival on too: both leases, the limit last');
    assert.strictEqual(Object.keys(layers).length, 1, 'no limit read: the card with the speed stays');
    assert.strictEqual(redPixels(last().px), 0, 'and nothing is red: no stale limit');
    const ring = (px) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 190 && px[i + 1] < 90 && px[i + 2] < 90 && px[i + 3] > 200) n++; return n; };
    assert.strictEqual(ring(last().px), 0, 'no sign rim either');
    console.log('ok   no limit read: the speed stays, without a limit');
    events.emit('shutdown');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
