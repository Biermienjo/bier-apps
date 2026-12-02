'use strict';
// Bier Cluster (0.15.0): the own design over the whole cluster: layers, the hole for the map, the strip that stays BMW's.
// From the repo root: node test/cockpit/bier-cluster.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '../..');
const VENDOR = path.join(ROOT, 'projects/cockpit-plus/vendor/cauliflowermossgrape-idrive7-apps');
const KIT = path.join(VENDOR, 'kit/runtime'), RL = path.join(VENDOR, 'apps/redline');
const APP = path.join(ROOT, 'projects/cockpit-plus/apps/id7_cockpit_plus');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    if (req === './cluster_render_client') return path.join(RL, 'cluster_render_client.js');
    if (req === './redline_hud_nav') return path.join(RL, 'hud-nav.js');
    if (req === './redline_nav') return path.join(RL, 'nav.js');
    return resolve.call(this, req, ...rest);
};
const { OverlayRenderer } = require(APP + '/overlay_renderer');
const bc = require(APP + '/bier_cluster');
const { Canvas } = require(path.join(KIT, 'canvas'));

// 1. the background: opaque, a hole where the map is, nothing below BMW's strip
{
    const L = bc.layout(true), cv = new Canvas(L.bg.iw, L.bg.ih);
    assert.strictEqual(L.bg.h, 660, 'the background stops at BMW\'s strip');
    bc.paintBackground(cv, true);
    const k = cv.w / 1920, at = (x, y) => cv.d[((Math.floor(y * k)) * cv.w + Math.floor(x * k)) * 4 + 3];
    const m = bc.mapRect();
    assert.strictEqual(at(m.x + m.w / 2, m.y + m.h / 2), 0, 'the map shows through the hole');
    assert.strictEqual(at(m.x + 4, m.y + 4), 0, 'also near its corner');
    assert.strictEqual(at(960, 40), 255, 'the rest is solid');
    assert.strictEqual(at(200, 640), 255);
    console.log('ok   background: solid, a hole for the map, ends at BMW\'s strip');
}

// 2. no layer reaches into BMW's bottom strip, and the pixel memory stays well under 16 MB
{
    const L = bc.layout(true);
    let bytes = 0;
    Object.keys(L).forEach((k) => {
        assert.ok(L[k].y + L[k].h <= 660, k + ' stays above BMW\'s strip');
        bytes += (L[k].iw || L[k].w) * (L[k].ih || L[k].h) * 8;
    });
    assert.ok(bytes < 10.5 * 1024 * 1024, 'pixel memory ' + (bytes / 1048576).toFixed(1) + ' MB');
    console.log('ok   layers above the strip, ' + (bytes / 1048576).toFixed(1) + ' MB of pixel memory');
}

// 2b. the rings: a step only touches pixels near the tip, and ends in the same picture as drawing it at once
{
    const W = bc.LAYERS.rings.w, H = bc.LAYERS.rings.h;
    const a = new bc.RingPainter(Canvas, W, H), b = new bc.RingPainter(Canvas, W, H), stepped = new Canvas(W, H), direct = new Canvas(W, H);
    a.set(stepped, 0, 0, 100, bc.COL.accent);
    const rect = a.set(stepped, 0, 0, 104, bc.COL.accent);
    assert.ok(rect && rect.w * rect.h < 6000, 'a small step changes a small rectangle: ' + JSON.stringify(rect));
    a.set(stepped, 0, 0, 60, bc.COL.accent);
    b.set(direct, 0, 0, 60, bc.COL.accent);
    assert.ok(Buffer.from(stepped.d.buffer).equals(Buffer.from(direct.d.buffer)), 'up and down again leaves nothing behind');
    // many random steps end in the same picture as drawing once (round ends leave no marks)
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const walk = new bc.RingPainter(Canvas, W, H), walked = new Canvas(W, H);
    let rect2 = null;
    for (let i = 0; i < 80; i++) {
        const lo = i % 3 ? 135 - random() * 130 : 0, hi = lo + (i % 7 ? random() * 135 : random() * 8);
        walk.set(walked, 1, lo, hi, i % 11 < 5 ? bc.COL.accent : bc.COL.green);
    }
    walk.set(walked, 1, 0, 90, bc.COL.accent);
    const once = new bc.RingPainter(Canvas, W, H), onceCv = new Canvas(W, H);
    once.set(onceCv, 1, 0, 90, bc.COL.accent);
    assert.ok(Buffer.from(walked.d.buffer).equals(Buffer.from(onceCv.d.buffer)), 'no marks left after many steps');
    rect2 = once.set(onceCv, 1, 0, 93, bc.COL.accent);
    assert.ok(rect2.w * rect2.h < 6000, 'a step with round ends is still small: ' + JSON.stringify(rect2));
    // round end: a pixel just before the start of the ring is painted
    const rad = (bc.RING.a0 - 0.6) * Math.PI / 180;
    const px = Math.floor(bc.RING.cx + Math.sin(rad) * bc.RING.outerR), py = Math.floor(bc.RING.cy - Math.cos(rad) * bc.RING.outerR);
    assert.ok(onceCv.d[(py * W + px) * 4 + 3] > 100, 'the ring has a round end');
    const motion = new bc.RingMotion(), to = bc.ringTargets({ speed: 130, engineOn: false, hvKw: -50, maxKw: 100 });
    const first = motion.step(to, 40);
    assert.ok(first[0].hi > 0 && first[0].hi < to[0].hi, 'eases towards the target');
    for (let i = 0; i < 60; i++) motion.step(to, 40);
    assert.strictEqual(motion.step(to, 40)[0].hi, to[0].hi, 'and arrives');
    assert.deepStrictEqual(to[1].col, bc.COL.green, 'regen is green');
    console.log('ok   rings: small updates, no leftovers, eased');
}

// 3. the renderer: the map is hosted in the hole, the layers are made, RPM or Power by engine state
{
    const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')) });
    const hosts = [], images = [], pixels = [];
    r.cr = { host: (t, o) => hosts.push(o), unhost() {}, on() {}, drop() {}, set() {}, image: (o) => { images.push(o); return images.length; }, pixels: (ref, rects, buf) => pixels.push([ref, buf.length]) };
    r.ready = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
    r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
    const profile = require(APP + '/vehicle_profile');
    assert.ok(profile, 'vehicle_profile loads');
    r._syncMapHost('fullview_dials', 'standard', false, true, 52);   // FullView stays as it was
    assert.strictEqual(hosts[0].w, 1632);
    r.mapBier = true; r.hostConfigKey = '';
    r._syncMapHost('fullview_dials', 'standard', false, true, 52);
    const h = hosts[1], m = bc.mapRect();
    assert.ok(h.x === m.x && h.y === m.y && h.w === m.w && h.h === m.h && !h.mask_mode, 'the map sits in the hole, no mask: ' + JSON.stringify(h));
    assert.ok(h.src_h % 8 === 0 && h.src_w % 4 === 0 && h.src_x % 2 === 0, 'the crop is packed-friendly');
    // paint it, electric then petrol
    r.readerLink.data = { limit: { kmh: 80, at: Date.now() } };
    const paint = (t) => { r._paintBierCluster({}, Object.assign({ speedKmh: 87 }, t), 'metric', { active: true, title: 'T', artist: 'A', totalSec: 200, remainSec: 100 }, null, { text: '22:54', remainSec: 840, remainMeters: 9200 }, Date.now()); };
    paint({ rpm: 0, hvKw: 18, soc: 46, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, false, 'electric: the Power ring');
    ['bc_bg', 'bc_rings', 'bc_num', 'bc_speed', 'bc_right', 'bc_turn', 'bc_alert', 'bc_temps'].forEach((n) => assert.ok(r.layers[n], n + ' exists'));
    assert.strictEqual(r.layers.bc_bg.cv.w, 960, 'the background is half size');
    assert.strictEqual(images.find((i) => i.iw === 960).w, 1920, 'shown at full size');
    assert.strictEqual(r.layers.bc_alert.visible, false, 'no alert, no chip');
    paint({ rpm: 1800, hvKw: 5, soc: 40, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, true, 'engine running: the RPM ring');
    paint({ rpm: 0, hvKw: -9, soc: 41, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, false, 'regen: back to Power');
    r._hideBierCluster();
    assert.ok(['bc_bg', 'bc_speed', 'bc_right'].every((n) => !r.layers[n].visible), 'switching away hides every layer');
    console.log('ok   renderer: map in the hole, layers made, RPM or Power by engine state, hidden on switching away');
}

// 4. the reader link: limit and alert come from the reader, old answers go
{
    const { ReaderLink } = require(APP + '/reader_link');
    const asked = [];
    const answers = { start: { eta: { arrival: '02:01', duration: '19 min', distance: '26 km', at: 1000 }, turn: { kind: 'left', distance: '250 m', at: 1000 } },
        limit: { limit: { kmh: 50, at: 1000 } }, alert: { alert: { kind: 'camera', distance: '300 m', at: 1000 } }, bier: { bier: true } };
    const link = new ReaderLink({ request: (c) => { asked.push(c); return Promise.resolve(answers[c]); } });
    link.poll(1000, true, true, true);
    setTimeout(() => {
        assert.deepStrictEqual(asked, ['start', 'limit', 'alert', 'bier'], 'it also tells Bier Route to leave the cluster to us');
        assert.strictEqual(link.eta(2000).text, '02:01');
        assert.strictEqual(link.eta(2000).remain, '19 min \u00B7 26 km');
        assert.strictEqual(link.turn(2000).kind, 'left');
        assert.strictEqual(link.turn(9000), null, 'a turn not seen for 6.5 s is gone');
        assert.strictEqual(link.data.bier, true);
        assert.strictEqual(link.limit(2000), 50);
        assert.strictEqual(link.limit(7000), null, 'a limit not seen for 5.5 s is gone');
        assert.strictEqual(link.alert(2000).label, 'Flitser');
        assert.strictEqual(link.alert(5000), null);
        const quiet = new ReaderLink({ request: () => { throw new Error('asked'); } });
        quiet.poll(1000, false, false);
        console.log('ok   reader link: asks limit and alert, answers expire, silent when not wanted');
    }, 20);
}
