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
time += 9000; reader.start('limit');
assert.strictEqual(reader.snapshot().limit, null, 'and is gone after eight seconds (0.5.8: was five)');
console.log('ok   the reader gives a limit two frames agree on');
const al = state(() => time);
al.setFront(true); al.start('alert');
const seeAlert = (a) => { time += 500; al.start('alert'); al.result(al.captureToken(), null, 'no-eta', null, null, time, a); return al.snapshot().alert; };
assert.strictEqual(seeAlert({ kind: 'camera', distance: '300 m' }), null, 'one frame is not enough');
assert.deepStrictEqual(Object.assign({}, seeAlert({ kind: 'camera', distance: '280 m' })), { kind: 'camera', distance: '280 m', at: time, seen: time });
assert.strictEqual(seeAlert(null).distance, '280 m', 'a frame without it: it stays a moment');
time += 3000; al.start('alert');
assert.strictEqual(al.snapshot().alert, null, 'and goes after 2.5 s');
// a turn is read without the arrival card (an alert covers it), and a few frames without the card keep it
const tn = state(() => time);
tn.setFront(true); tn.start('navigation', true);
const seeTurn = (turn) => { time += 500; tn.start('navigation', true); tn.result(tn.captureToken(), null, 'no-eta', turn, null, time); return tn.snapshot().turn; };
seeTurn({ kind: 'straight', distance: '900 m' });
assert.strictEqual(seeTurn({ kind: 'straight', distance: '880 m' }).distance, '880 m', 'two frames, with no arrival card');
assert.ok(seeTurn(null) && seeTurn(null) && seeTurn(null), 'three frames without the card keep it');
assert.strictEqual(seeTurn(null), null, 'the fourth takes it away');
console.log('ok   the reader: alerts, and turns without the arrival card');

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
    watched.VehicleCondition({ statusConditionVehicle: 5 }); watched.VehicleCondition({ statusConditionVehicle: 10 });   // a new drive: nothing held
    settings.set('cluster', true);
    await wait(50);
    assert.ok(asked.indexOf('eta') >= 0 && asked.indexOf('limit') > asked.indexOf('eta'), 'with the arrival on too: both leases, the limit last');
    assert.strictEqual(Object.keys(layers).length, 1, 'no limit read: the card with the speed stays');
    assert.strictEqual(redPixels(last().px), 0, 'and nothing is red: no stale limit');
    const ring = (px) => { let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 190 && px[i + 1] < 90 && px[i + 2] < 90 && px[i + 3] > 200) n++; return n; };
    assert.strictEqual(ring(last().px), 0, 'no sign rim either');
    console.log('ok   no limit read: the speed stays, without a limit');
    values.limitHud = false; values.alertHud = true; values.cluster = false;
    asked.length = 0; uploads.length = 0;
    answer = { code: 'live', alert: { kind: 'camera', distance: '200 m', at: Date.now() } };
    settings.set('alertHud', true);
    await wait(80);
    assert.ok(asked.indexOf('alert') >= 0, 'the alert lease is asked for: ' + asked.join(' '));
    assert.ok(Object.keys(layers).length === 1 && uploads.length > 0, 'a card for the alert');
    const card = layers[Object.keys(layers)[0]];
    assert.ok(card.target === 'hud' && card.z === 14, JSON.stringify(card));
    answer = { code: 'live', alert: null };
    await wait(700);
    assert.strictEqual(Object.keys(layers).length, 0, 'no alert: no card');
    console.log('ok   an alert card on the HUD while Waze shows one');
    // 0.8.2: with Bier Cluster on, the HUD shows what the cluster shows (Bier Cockpit's /dev/shm/bier-cluster-now.json)
    const fs = require('fs'), realRead = fs.readFileSync;
    let shared = null;
    fs.readFileSync = function (file) {
        if (file === '/dev/shm/bier-cluster-now.json') { if (!shared) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return JSON.stringify(shared); }
        return realRead.apply(this, arguments);
    };
    values.alertHud = false; values.limitHud = true;
    uploads.length = 0;
    answer = { code: 'live', bier: true, limit: null };                  // the reader lost the sign
    shared = { at: Date.now(), turn: null, limit: 50, alert: null };      // the cluster still holds 50
    settings.set('limitHud', true);
    await wait(400);
    assert.ok(uploads.length > 0 && ring(last().px) > 0, 'the cluster holds 50: the HUD shows the sign too');
    watched.VehicleCondition({ statusConditionVehicle: 5 }); watched.VehicleCondition({ statusConditionVehicle: 10 });
    shared = { at: Date.now() - 5000, turn: null, limit: 50, alert: null };   // Bier Cockpit gone: its old values are not used
    await wait(400);
    assert.strictEqual(ring(last().px), 0, 'an old share is not used: the reader\'s (no limit)');
    fs.readFileSync = realRead;
    console.log('ok   with Bier Cluster: the HUD shows the cluster\'s limit (held), not the raw reading');
    // 0.8.3: without Bier Cluster (the small map), Bier Route itself counts the turn down and holds the limit
    values.turnHud = true;
    answer = { code: 'live', turn: { kind: 'left', distance: '300 m', at: Date.now(), seen: Date.now() }, limit: { kmh: 70, at: Date.now() } };
    watched.statusCarSpeed2({ speedVehicleCentreOfGravity: 72 * 64 });
    settings.set('turnHud', true);
    await wait(300);
    assert.strictEqual(bg.snapshot().shown.turn, '300 m', JSON.stringify(bg.snapshot().shown));
    const t0 = Date.now();
    await wait(1000);
    const drove = Math.round(72 / 3.6 * (Date.now() - t0 + 300) / 1000);
    const shownTurn = Number(String(bg.snapshot().shown.turn).replace(' m', ''));
    assert.ok(Math.abs(300 - drove - shownTurn) <= 15, 'counted down with the speed: ' + shownTurn + ' (drove ~' + drove + ' m)');
    answer = { code: 'live', turn: answer.turn, limit: null };                 // the sign not read for a while
    await wait(6200);
    assert.strictEqual(bg.snapshot().shown.limit, 70, 'the limit is held past the reader\'s own 5.5 s');
    console.log('ok   without Bier Cluster: the turn counted down with the car\'s speed, the limit held');
    // 0.8.5: Bier Cockpit's style "Bier Waze": the cluster's arrival, turn, limit and alert cards come by themselves
    Object.keys(values).forEach((k) => { if (/^(cluster|turnCluster|limitCluster|alertCluster|hud|turnHud|limitHud|alertHud)$/.test(k)) values[k] = false; });
    settings.set('hud', false);
    await wait(400);
    assert.strictEqual(Object.keys(layers).length, 0, 'every switch off: no card');
    const realRead2 = fs.readFileSync;
    fs.readFileSync = function (file) {
        if (file === '/dev/shm/bier-cockpit-map-host') return JSON.stringify({ mode: 'bier_waze', at: Date.now() });
        return realRead2.apply(this, arguments);
    };
    answer = { code: 'live', eta: { arrival: '12:30', duration: '8 min', distance: '5 km', at: Date.now() },
        turn: { kind: 'left', distance: '300 m', at: Date.now(), seen: Date.now() }, limit: { kmh: 70, at: Date.now() } };
    FakeRenderer.prototype.targets = 'map:1088x480,panel:1920x720,hud:800x480';   // a cluster with the whole panel
    await wait(3600);
    const targets = Object.keys(layers).map((k) => layers[k].target);
    // 0.8.7 / 0.8.8: on the HUD the turn arrow, the arrival and the limit sign, whatever its switches say (here all off)
    const hudParts = Object.keys(layers).map((k) => layers[k]).filter((l) => l.target === 'hud');
    assert.strictEqual(hudParts.length, 3, 'three HUD cards (turn arrow, arrival, limit): ' + JSON.stringify(hudParts.map((l) => [l.w, l.h, l.z])));
    assert.ok(hudParts.every((l) => l.z !== 14), 'no alert card on the HUD');
    assert.ok(Object.keys(layers).map((k) => layers[k]).filter((l) => l.target === 'panel').length >= 3, 'arrival, turn and limit on the cluster');
    // 0.8.6: the limit sign small, top left in Waze's window (it stood over BMW's speed)
    const sign = Object.keys(layers).map((k) => layers[k]).find((l) => l.target === 'panel' && l.w === 64);
    assert.ok(sign && sign.x === 608 && sign.y === 134 && sign.h === 96, 'the sign small, top left: ' + JSON.stringify(Object.keys(layers).map((k) => [layers[k].x, layers[k].y, layers[k].w, layers[k].h])));
    fs.readFileSync = realRead2;
    console.log('ok   the Bier Waze style: arrival, turn and limit on the cluster with every switch off');
    events.emit('shutdown');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
