'use strict';
// Bier Waze 0.1.0 on the bench: a stand-in reader socket, cluster renderer and car (CarPlay's waypoints, READY, speed).
// From the repo root: node test/bier-waze/bier-waze.test.js
const assert = require('assert');
const Module = require('module');
const path = require('path');
const { EventEmitter } = require('events');
const APP = path.join(__dirname, '../../projects/sound-drive/apps/bier_waze');
const KIT = path.join(__dirname, '../../projects/sound-drive/kit/runtime');

const { decodeWaypoints } = require(APP + '/carplay_eta');
const trip = { estimatedArrivalTime: { time: { hour: 18, minute: 42 } }, formattedDistance: { rawDistance: 19320, distance: '12.0', unit: 'MILE_US' }, travelTime: 1440, isCheckeredFlag: true };
assert.deepStrictEqual(decodeWaypoints({ value: { waypoints: [{ travelTime: 120 }, trip] } }), { arrival: '18:42', duration: '24 min', distance: '19 km' });
assert.deepStrictEqual(decodeWaypoints({ waypoints: { value: [{ value: Object.assign({}, trip, { formattedDistance: { rawDistance: 4300 } }) }] } }),
    { arrival: '18:42', duration: '24 min', distance: '4,3 km' });
assert.strictEqual(decodeWaypoints([{ travelTime: 0, formattedDistance: { rawDistance: 0 } }]), null, 'zeros: no route');
assert.strictEqual(decodeWaypoints([{ travelTime: 4294967295, estimatedArrivalTime: { time: { hour: 24, minute: 1 } } }]), null, 'invalid values');
assert.strictEqual(decodeWaypoints(null), null);
console.log('ok   CarPlay waypoints -> arrival, time and distance left');
{
    // 0.2.5 (Nathan): from 10 km Waze shows whole kilometres: "42 km" read again must not undo the count
    const { Odometer, Countdown } = require(APP + '/countdown');
    const odo = new Odometer(), c = new Countdown();
    let t = 1000;
    odo.add(t, 108);                                       // 30 m a second
    c.feed('straight', '42 km', t, odo);
    const seen = [];
    for (let i = 1; i <= 60; i++) {                        // a minute, 1,8 km
        t += 1000; odo.add(t, 108);
        c.feed('straight', i < 20 ? '42 km' : i < 53 ? '41 km' : '40 km', t, odo);
        seen.push(Number(c.value(odo).replace(' km', '').replace(',', '.')));
    }
    assert.ok(seen.every((v, i) => !i || v <= seen[i - 1]), 'never back up: ' + seen.join(' '));
    assert.strictEqual(seen[9], 41.7); assert.strictEqual(seen[59], 40.2);
    c.feed('straight', '55 km', t + 1000, odo);
    assert.strictEqual(c.value(odo), '55,0 km', 'a reroute still counts');
    console.log('ok   whole kilometres: counted down between Waze\'s steps');
}

let answer = { code: 'hidden' };
const asked = [];
const fakeNet = { createConnection(sock, connected) {
    const s = new EventEmitter();
    s.setTimeout = () => {}; s.destroy = () => {};
    s.write = (text) => { asked.push(text.trim()); setImmediate(() => { s.emit('data', Buffer.from(JSON.stringify(answer))); s.emit('end'); }); };
    setImmediate(connected);
    return s;
} };
const layers = {};
let refs = 0;
class FakeRenderer extends EventEmitter {
    connect() { this.targets = 'map:1088x480,panel:1920x720,hud:800x480'; setImmediate(() => this.emit('ready')); }
    image(o) { const ref = ++refs; layers[ref] = o; return ref; }
    set(ref, o) { if (layers[ref]) Object.assign(layers[ref], o); } drop(ref) { delete layers[ref]; }
    close() { Object.keys(layers).forEach((k) => delete layers[k]); }
    pixels(ref, areas, px) { if (layers[ref]) layers[ref].px = Buffer.from(px); return true; }
}
let app;
const resolve = Module._resolveFilename, load = Module._load;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    return resolve.call(this, req, ...rest);
};
Module._load = function (req) {
    if (req === 'net') return fakeNet;
    if (/kit[\/\\]runtime[\/\\]mgu$|^\.\/kit\/mgu$/.test(req)) return { run: (a) => { app = a; } };
    if (req === './cluster_render_client') return { ClusterRender: FakeRenderer };
    return load.apply(this, arguments);
};
require(APP + '/main.js');
const spec = require(APP + '/app.json');
const values = {}; spec.settings.forEach((s) => { values[s.key] = s.default; });
const changed = [];
const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; changed.forEach((f) => f()); }, onChange: (f) => changed.push(f) };
const hooks = {};
const signals = { watch: (iface, inst, h) => { hooks[iface.split('.').pop()] = h; return Promise.resolve({ proxy: null, shutdown() {} }); } };
const logs = [];
const events = new EventEmitter();
const bg = app.background({ app: events, settings, signals, log: { info: (m) => logs.push(m), warn() {}, error: assert.fail } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const on = (target) => Object.keys(layers).map((k) => layers[k]).filter((l) => l.target === target);
(async () => {
    await wait(20);
    hooks.VehicleCondition.VehicleCondition({ statusConditionVehicle: 10 });
    hooks.Vehicle2.statusCarSpeed2({ speedVehicleCentreOfGravity: 72 * 64 });
    // Waze not on the centre screen: the arrival still comes, from CarPlay
    hooks.CarPlayManager.projectedGuidanceActive(true);
    hooks.ProjectedModeGuiding.waypoints({ value: { waypoints: [trip] } });
    await wait(300);
    assert.strictEqual(bg.snapshot().shown.eta, '18:42  ·  24 min  ·  19 km');
    assert.strictEqual(bg.snapshot().shown.etaSource, 'carplay');
    assert.strictEqual(on('map').length, 1, 'the arrival pill on the cluster (no turn or limit without Waze on screen)');
    assert.strictEqual(on('hud').length, 1, 'and on the HUD');
    assert.ok(logs.some((l) => /^carplay waypoints: /.test(l)) && logs.some((l) => /^carplay projectedGuidanceActive: /.test(l)), 'the probe logs what CarPlay sends');
    console.log('ok   the arrival from CarPlay with Waze not on the screen, on the cluster and the HUD');
    // Waze on the screen: the turn (counted down) and the limit (small sign top left in Waze's window)
    answer = { code: 'live', eta: { arrival: '18:40', duration: '25 min', distance: '20 km', at: Date.now() },
        turn: { kind: 'left', distance: '300 m', at: Date.now(), seen: Date.now() }, limit: { kmh: 70, at: Date.now() } };
    await wait(400);
    assert.ok(asked.indexOf('start') >= 0 && asked.indexOf('limit') >= 0, 'the reader is asked: ' + asked.join(' '));
    assert.strictEqual(bg.snapshot().shown.etaSource, 'carplay', 'CarPlay\'s arrival wins over the screen\'s');
    assert.strictEqual(on('map').length, 3, 'cluster: arrival, turn, limit');
    assert.strictEqual(on('hud').length, 3, 'HUD: arrival, turn, limit');
    const sign = on('map').find((l) => l.w === 64);
    assert.ok(sign && sign.x === 192 && sign.y === 14, 'the limit sign small, top left in Waze\'s window');
    // 0.1.1: the limit is the sign alone (corners see-through: no card, no speed beside it), top right on the HUD
    for (const target of ['map', 'hud']) {
        const l = on(target).find((x) => (target === 'map' ? x.w === 64 : x.w === 56));
        assert.ok(l && l.px, target + ': the sign is drawn');
        const alpha = (x, y) => l.px[(y * l.iw + x) * 4 + 3];
        assert.strictEqual(alpha(3, 3) + alpha(l.iw - 4, l.ih - 4), 0, target + ': nothing around the sign');
        assert.ok(alpha(l.iw >> 1, l.ih >> 1) === 255, target + ': the sign in the middle');
    }
    const hudSign = on('hud').find((x) => x.w === 56);
    assert.ok(hudSign.x > 500 && hudSign.y < 100, 'top right on the HUD: ' + hudSign.x + ',' + hudSign.y);
    const t0 = Date.now();
    await wait(1000);
    const drove = 72 / 3.6 * (Date.now() - t0 + 400) / 1000;
    const d = Number(String(bg.snapshot().shown.turn).replace(' m', ''));
    assert.ok(Math.abs(300 - drove - d) <= 15, 'the turn counted down with the speed: ' + d);
    assert.strictEqual(on('panel').length, 0, 'nothing on the whole panel: BMW keeps its boxes (the music player)');
    console.log('ok   with Waze on the screen: turn counted down, limit sign; CarPlay\'s arrival kept');
    // the HUD switched off: only the cluster
    settings.set('hud', false);
    await wait(300);
    assert.strictEqual(on('hud').length, 0, 'HUD off: nothing there');
    assert.strictEqual(on('map').length, 3);
    // the route ends: CarPlay says no guidance, Waze gone from the screen
    hooks.CarPlayManager.projectedGuidanceActive(false);
    answer = { code: 'hidden' };
    await wait(6000);
    assert.strictEqual(bg.snapshot().shown.eta, null, 'no arrival after the route');
    assert.strictEqual(bg.snapshot().shown.turn, null);
    assert.strictEqual(bg.snapshot().shown.limit, 70, 'the limit is held a while (20 s)');
    console.log('ok   HUD switch, the route ending, the limit held');
    // 0.2.0: every card moves and resizes on its own; example cards for setting up, also when not READY
    const layout = require(APP + '/layout');
    assert.deepStrictEqual(layout.rectOf(settings, layout.PARTS[2]), { x: 608, y: 134, w: 64, h: 96 }, 'defaults unchanged');
    hooks.VehicleCondition.VehicleCondition({ statusConditionVehicle: 5 });
    await wait(300);
    assert.strictEqual(Object.keys(layers).length, 0, 'not READY: nothing');
    settings.set('hud', true);
    bg.setExample(true);
    await wait(300);
    assert.strictEqual(on('map').length, 3, 'example: all three on the cluster');
    assert.strictEqual(on('hud').length, 3, 'and on the HUD');
    const limit = layout.PARTS.find((p) => p.id === 'limit_hud');
    const before = on('hud').find((l) => l.w === 56);
    const x0 = before.x, y0 = before.y;
    layout.move(settings, limit, -1, 0); layout.move(settings, limit, 0, 1);
    assert.strictEqual(before.x, x0 - 10, 'moved at once'); assert.strictEqual(before.y, y0 + 10);
    layout.resize(settings, limit, 2);
    assert.strictEqual(before.w, 67, 'resized: ' + before.w);
    assert.strictEqual(values.limitClusterX, 640, 'the cluster card kept its own place');
    layout.reset(settings, limit);
    assert.deepStrictEqual([before.x, before.y, before.w], [x0, y0, 56], 'reset');
    for (let i = 0; i < 100; i++) layout.move(settings, limit, 1, -1);
    assert.ok(before.x + before.w <= 800 && before.y >= 0, 'stays on the HUD');
    layout.reset(settings, limit);
    bg.setExample(false);
    await wait(100);
    assert.strictEqual(Object.keys(layers).length, 0, 'example off: gone');
    console.log('ok   0.2.0: move, resize, reset per card; example cards without READY');
    events.emit('shutdown');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
