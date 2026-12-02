'use strict';
// Bier Cluster (0.15.0, Platinum 0.16.0): the own design over the whole cluster: layers, the hole for the map, the strip
// that stays BMW's, the needles, the speed number.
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
    const H = bc.HOLE;
    assert.strictEqual(at(H.x + 4, H.y + 40), 0, 'also near its edge');
    assert.ok(m.x < H.x && m.y < H.y && m.x + m.w > H.x + H.w && m.y + m.h > H.y + H.h, 'the map is larger than the hole: no gap at its rim');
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

// a face is stored at FACE_STORE and shown at FACE: is it lit 200 panel px out along the needle at frac?
function faceLit(cv, frac, channel) {
    const k = cv.w / bc.FACE, a = bc.needleAngle(frac) * Math.PI / 180;
    const px = Math.round(cv.w / 2 + Math.sin(a) * 200 * k), py = Math.round(cv.w / 2 - Math.cos(a) * 200 * k);
    return cv.d[(py * cv.w + px) * 4 + (channel === undefined ? 3 : channel)];
}

// 2b. the needles: where they point, the GPU layer and the pixel needle agree, the glide animation
{
    const fr = bc.needleFracs({ speed: 120, engineOn: false, hvKw: 50, maxKw: 100 });
    assert.strictEqual(fr.left, 0.5, '120 of 240 km/h: half way');
    assert.strictEqual(fr.mode, 'power');
    assert.ok(Math.abs(fr.right - 0.6) < 1e-9, '50 of 100 kW: 0.2 + 0.8 x 0.5');
    assert.ok(bc.needleFracs({ engineOn: false, hvKw: -50, maxKw: 100 }).right === 0, 'full regen: the start of the CHARGE zone');
    const rpm = bc.needleFracs({ speed: 0, engineOn: true, rpm: 3500 });
    assert.ok(rpm.mode === 'rpm' && rpm.right === 0.5, '3500 of 7000 rpm');
    assert.strictEqual(bc.needleAngle(0), 240);
    assert.strictEqual(bc.needleAngle(1), 480);
    // the GPU needle is the layer drawn pointing up and turned clockwise about the dial's centre; the pixel needle
    // must cover the same pixels: a point 200 px out along the needle
    const N = bc.LAYERS.needleL, nv = new Canvas(N.w, N.h);
    bc.paintNeedle(nv);
    assert.ok(nv.d[((N.h - 200) * N.w + N.w / 2) * 4 + 3] > 200, 'the needle layer is lit 200 px above its pivot');
    assert.strictEqual(nv.d[((N.h - 100) * N.w + N.w / 2) * 4 + 3], 0, 'and not near the centre (the speed is there)');
    const face = new Canvas(bc.FACE_STORE, bc.FACE_STORE), frac = 0.3;
    bc.paintNeedleOn(face, frac);
    assert.ok(faceLit(face, frac) > 200, 'the pixel needle points the same way');
    // the glide (0.16.7): one animation a needle at most every 100 ms, gliding 100 ms from where the needle is
    const g = new bc.GlideAnimator(100);
    assert.strictEqual(g.target([250], 0), '0:250 100:250');
    assert.strictEqual(g.target([260], 50), null, 'within 100 ms: not yet (the cluster queues what comes too fast)');
    assert.strictEqual(g.target([300], 200), '0:250 100:300', 'from 250, where it is');
    const k = g.target([320], 250);
    assert.strictEqual(k, null, '50 ms later: not yet');
    const k2 = g.target([320], 300).split(' ');
    assert.strictEqual(k2[0], '0:300', 'the glide to 300 has ended at 300 ms: it starts there');
    assert.strictEqual(k2[1], '100:320');
    // at most ten a second however fast the readings come
    let sentCount = 0;
    const g2 = new bc.GlideAnimator(100);
    for (let t = 0; t < 1000; t += 30) if (g2.target([t / 10], t)) sentCount++;
    assert.ok(sentCount <= 10, 'at most ten a second: ' + sentCount);
    console.log('ok   needles: scale, GPU layer and pixel needle agree, glide from where it is');
}

// 2c. the drawing: long texts stay in their boxes, the right dial's scale follows the mode
{
    const L = bc.LAYERS;
    const music = new Canvas(L.music.w, L.music.h);
    bc.paintMusic(music, { title: 'A very long title that will never fit in the music card at all, really', artist: 'Someone', album: 'Something', totalSec: 200, remainSec: 50, playing: false });
    const top = new Canvas(L.top.w, L.top.h);
    assert.strictEqual(bc.paintTop(top, null, null), false, 'no turn and no arrival: no bar');
    assert.strictEqual(bc.paintTop(top, { kind: 'left', dist: '1,2 km', road: 'A very long street name that goes on and on and on' }, { text: '22:54', remain: '14 min · 9,2 km' }), true);
    assert.ok(bc.rightScale('rpm', 6500).zone.from > 0.9 && bc.rightScale('power').labels[0] === 'CHG');
    assert.strictEqual(bc.gearText('D', 'D', 4), 'D4');
    assert.strictEqual(bc.gearText('D', 'S', 3), 'S3');
    assert.strictEqual(bc.gearText('P', 'D', 0), 'P');
    assert.strictEqual(bc.gearText(undefined, undefined, undefined), '');
    // the album art is scaled into its square
    const cv = new Canvas(200, 200), n = 176, d = Buffer.alloc(n * n * 4, 200);
    bc.blitCover(cv, { w: n, h: n, d }, 10, 10, 100, 10);
    assert.ok(cv.d[(60 * 200 + 60) * 4 + 3] === 255 && cv.d[(150 * 200 + 150) * 4 + 3] === 0, 'the cover fills its 100 px square and no more');
    console.log('ok   drawing: bars and cards, gear names, the scale per mode, the cover scaled');
}

// 3. the renderer: the map is hosted in the hole, the layers are made, the right dial by engine state (pixel needles)
{
    const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')) });
    const hosts = [], images = [], pixels = [];
    r.cr = { host: (t, o) => hosts.push(o), unhost() {}, on() {}, drop() {}, set() {}, image: (o) => { images.push(o); return images.length; }, pixels: (ref, rects, buf) => pixels.push([ref, buf.length]) };
    r.ready = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
    r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
    r._syncMapHost('fullview_dials', 'standard', false, true, 52);   // FullView stays as it was
    assert.strictEqual(hosts[0].w, 1632);
    r.mapBier = true; r.hostConfigKey = '';
    r._syncMapHost('fullview_dials', 'standard', false, true, 52);
    const h = hosts[1], m = bc.mapRect();
    assert.ok(h.x === m.x && h.y === m.y && h.w === m.w && h.h === m.h && !h.mask_mode, 'the map sits in the hole, no mask: ' + JSON.stringify(h));
    assert.ok(h.src_h % 8 === 0 && h.src_w % 4 === 0 && h.src_x % 2 === 0, 'the crop is packed-friendly');
    r.readerLink.data = { limit: { kmh: 80, at: Date.now() } };
    const media = { active: true, title: 'T', artist: 'A', totalSec: 200, remainSec: 100 };
    const paint = (t) => { r._paintBierCluster({}, Object.assign({ speedKmh: 87, stage: 'D', gear: 4 }, t), 'metric', media, null, { text: '22:54', remainSec: 840, remainMeters: 9200 }, Date.now()); };
    paint({ rpm: 0, hvKw: 18, soc: 46, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, false, 'electric: Power %');
    ['bc_bg', 'bc_faceL', 'bc_faceP', 'bc_infoL', 'bc_infoR', 'bc_num', 'bc_top', 'bc_music', 'bc_alert'].forEach((n) => assert.ok(r.layers[n], n + ' exists'));
    assert.ok(images.every((i) => !i.klass || i.klass === 'overlay'), 'every layer in the overlay class');
    assert.strictEqual(r.layers.bc_bg.cv.w, 640, 'the background is stored at a third');
    assert.strictEqual(images.find((i) => i.iw === 640).w, 1920, 'shown at full size');
    assert.strictEqual(r.layers.bc_alert.visible, false, 'no alert, no chip');
    assert.strictEqual(r.layers.bc_top.visible, true, 'the arrival bar shows');
    // no GPU needles here (no animate): the needle is drawn on the left face at 87 km/h
    const fl = r.layers.bc_faceL;
    assert.ok(faceLit(fl.cv, 87 / 240, 0) > 200, 'the pixel needle on the left face');
    assert.strictEqual(r.layers.bc_faceP.visible, true, 'the power scale shows');
    paint({ rpm: 1800, hvKw: 5, soc: 40, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, true, 'engine running: revs');
    assert.ok(r.layers.bc_faceR && r.layers.bc_faceR.visible && !r.layers.bc_faceP.visible, 'the rev scale shows instead, the power one hidden');
    paint({ rpm: 0, hvKw: -9, soc: 41, frangeKm: 410 });
    assert.strictEqual(r.bcState.engineOn, false, 'regen: back to Power');
    r._hideBierCluster();
    assert.ok(['bc_bg', 'bc_faceL', 'bc_infoR', 'bc_music'].every((n) => !r.layers[n].visible), 'switching away hides every layer');
    console.log('ok   renderer: map in the hole, layers made, right dial by engine state, hidden on switching away');
}

// 3b. the needles on the GPU: two image layers turned about the dial centres, each reading a short rotate animation;
// a layer in state error: back to pixel needles, the needle layers dropped
{
    const mk2 = () => {
        const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')) });
        const sent = [], handlers = {};
        let n = 1;
        r.ClusterRenderCtor = function () {
            return { on: (ev, fn) => { handlers[ev] = fn; }, connect() {}, host() {}, unhost() {}, drop: (ref) => sent.push(['drop', ref]),
                set: (ref, o) => sent.push(['set', ref, o]), image: (o) => { sent.push(['image', o, n]); return n++; }, pixels() { return true; },
                animate: (ref, o) => { sent.push(['animate', ref, o]); return 1; } };
        };
        r.connect();
        r.ready = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
        r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
        return { r, sent, handlers };
    };
    const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')) });
    const sent = [], handlers = {}, dropped = [];
    let next = 1;
    r.ClusterRenderCtor = function () {
        return { on: (ev, fn) => { handlers[ev] = fn; }, connect() {}, host() {}, unhost() {}, drop: (ref) => dropped.push(ref),
            set: (ref, o) => sent.push(['set', ref, o]), image: (o) => { sent.push(['image', o, next]); return next++; }, pixels: (ref, rects, buf) => { sent.push(['pixels', ref, buf.length]); return true; },
            animate: (ref, o) => { sent.push(['animate', ref, o]); return 1; } };
    };
    r.connect();
    r.ready = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
    r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
    let speed = 60;
    r.bcLive = () => ({ speedKmh: speed, rpm: 0, hvKw: 20 });
    const paint = (now) => r._paintBierCluster({}, { speedKmh: speed, rpm: 0, hvKw: 20 }, 'metric', null, null, null, now);
    paint(1000);
    const needles = sent.filter((m) => m[0] === 'image' && m[1].w === 24);
    assert.strictEqual(needles.length, 2, 'two needle layers');
    needles.forEach((m) => {
        const o = m[1];
        assert.ok(o.klass === 'overlay' && o.sampling === 'bilinear' && o.px === 12 && o.py === o.h, 'turned about the dial centre, smooth: ' + JSON.stringify(o));
    });
    assert.strictEqual(needles[0][1].x + needles[0][1].px, bc.LEFT.cx);
    assert.strictEqual(needles[0][1].y + needles[0][1].py, bc.LEFT.cy, 'the left pivot is the left dial\'s centre');
    assert.strictEqual(needles[1][1].x + needles[1][1].px, bc.RIGHT.cx);
    assert.strictEqual(needles[1][1].y + needles[1][1].py, bc.RIGHT.cy, 'the right pivot is the right dial\'s centre');
    const anims = (ref) => sent.filter((m) => m[0] === 'animate' && m[1] === ref).map((m) => m[2]);
    const leftRef = needles[0][2];
    assert.strictEqual(anims(leftRef).length, 1);
    assert.strictEqual(anims(leftRef)[0].property, 'rotate');
    assert.ok(anims(leftRef)[0].keys.endsWith(':' + bc.needleAngle(60 / 240)), 'to 60 km/h: ' + anims(leftRef)[0].keys);
    // the faces carry no needle then
    const fl = r.layers.bc_faceL;
    assert.strictEqual(faceLit(fl.cv, 60 / 240), 0, 'no needle drawn on the face');
    // the right dial switches between revs and power: each scale is drawn once, then only shown or hidden
    const ps = (rpm, kw, at) => r._paintBierCluster({}, { speedKmh: speed, rpm, hvKw: kw }, 'metric', null, null, null, at);
    ps(2000, 5, 1010); ps(0, 20, 1020);
    const faces = () => [r.layers.bc_faceR.ref, r.layers.bc_faceP.ref];
    const before = sent.filter((m) => m[0] === 'pixels' && faces().includes(m[1])).length;
    ps(2000, 5, 1030); ps(0, 20, 1040); ps(2200, 5, 1050);
    assert.strictEqual(sent.filter((m) => m[0] === 'pixels' && faces().includes(m[1])).length, before, 'switching back and forth sends no face again');
    r.bcLive = () => ({ speedKmh: speed, rpm: 0, hvKw: 20 }); ps(0, 20, 1055);
    speed = 90; r._bcFrame(1060);
    assert.strictEqual(anims(leftRef).length, 1, 'not within 100 ms of the last (0.16.7)');
    r._bcFrame(1110);
    assert.strictEqual(anims(leftRef).length, 2, 'then the next glide');
    const to = Number(anims(leftRef)[1].keys.split(' ')[1].split(':')[1]);
    assert.ok(to > bc.needleAngle(90 / 240) && to <= bc.needleAngle(96 / 240) + 0.01, 'aimed a little ahead of 90 km/h while it rises: ' + to);
    speed = 91;
    r._stopBcFrames();
    // the renderer rejects the needle layer: pixels again, both needle layers dropped
    handlers.layer(leftRef, 'error', 'the renderer refused it');
    assert.ok(dropped.includes(leftRef) && dropped.includes(needles[1][2]), 'both needle layers dropped');
    paint(2000);
    assert.ok(faceLit(fl.cv, 91 / 240) > 200,
        'the needle is drawn on the face now');
    r._stopBcFrames();
    // 0.16.7: a service without animations (animate refused): the needles are turned by set(), not drawn as pixels
    {
        const t2 = mk2();
        t2.r.bcLive = () => ({ speedKmh: 80, rpm: 0, hvKw: 20 });
        t2.r._paintBierCluster({}, { speedKmh: 80, rpm: 0, hvKw: 20 }, 'metric', null, null, null, 5000);
        const nref = t2.sent.find((m) => m[0] === 'image' && m[1].w === 24)[2];
        t2.handlers.refused('animate', nref, 'unknown op');
        t2.r._bcFrame(5200);
        assert.ok(t2.r._bcNeedles && t2.sent.some((m) => m[0] === 'set' && m[1] === nref && typeof m[2].rotate === 'number'), 'turned by set()');
        assert.ok(!t2.sent.some((m) => m[0] === 'drop' && m[1] === nref), 'and kept');
        t2.r._stopBcFrames();
    }
    console.log('ok   GPU needles: turned about the dial centres, a glide per reading, pixels when rejected');
}

// 3c. the speed number as GPU text: the atlas laid out as the service does gives the pixel number; setText per change
{
    const f = bc.numberFont(Canvas), A = bc.numberAnchor(), N = bc.LAYERS.num;
    assert.ok(f.w <= 2048 && f.h <= 2048 && f.w % 4 === 0, 'the atlas fits the service: ' + f.w + ' x ' + f.h);
    const glyph = {};
    f.glyphs.split(' ').forEach((g) => { const [cp, v] = g.split(':'); glyph[String.fromCharCode(+cp)] = v.split(',').map(Number); });
    // lay "87" out in the number's layer: centred by advances, line top at baseline - baselineY
    const out = new Uint8Array(N.w * N.h), str = '87';
    const width = Array.from(str).reduce((a, ch) => a + glyph[ch][6], 0);
    let pen = A.x - N.x - width / 2;
    const lineTop = A.baseline - f.baselineY - N.y;
    for (const ch of str) {
        const [gx, gy, gw, gh, ox, oy, adv] = glyph[ch];
        for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
            const px = Math.round(pen + ox + x), py = lineTop + oy + y;
            if (px >= 0 && px < N.w && py >= 0 && py < N.h) out[py * N.w + px] = Math.max(out[py * N.w + px], f.pixels[(gy + y) * f.w + gx + x]);
        }
        pen += adv;
    }
    const cv = new Canvas(N.w, N.h);
    bc.paintNumber(cv, 87, false);
    let diff = 0, ink = 0;
    for (let i = 0; i < N.w * N.h; i++) { const a = cv.d[i * 4 + 3]; if (a > 128) ink++; if (Math.abs(a - out[i]) > 128) diff++; }
    assert.ok(ink > 2000 && diff < ink * 0.03, 'the GPU number lands where the pixel number is (' + diff + ' of ' + ink + ' px differ)');

    const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bc-')) });
    const sent = [], handlers = {};
    let next = 1;
    r.ClusterRenderCtor = function () {
        return { on: (ev, fn) => { handlers[ev] = fn; }, connect() {}, host() {}, unhost() {}, drop() {}, set: (ref, o) => sent.push(['set', ref, o]),
            image: () => next++, pixels() {}, effect: () => next++, uniform() {}, animate: () => 1,
            font: (o) => { sent.push(['font', o]); return next++; }, text: (o) => { sent.push(['text', o]); return next++; },
            setText: (ref, t) => sent.push(['setText', t, ref]), textStyle: (ref, o) => sent.push(['style', o.color]) };
    };
    r.connect();
    r.ready = true; r.crTexts = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
    r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
    let speed = 48;
    r.bcLive = () => ({ speedKmh: speed });
    r.readerLink.data = { limit: { kmh: 50, at: Date.now() } };
    const paint = () => r._paintBierCluster({}, { speedKmh: speed, rpm: 0, hvKw: 5 }, 'metric', null, null, null, Date.now());
    paint();
    const text = sent.find((m) => m[0] === 'text');
    assert.ok(sent.find((m) => m[0] === 'font') && text && text[1].size === f.line, 'a font and a text layer for the number');
    assert.strictEqual(text[1].klass, 'overlay', 'the number in the overlay class, over the background');
    assert.ok(!r.layers.bc_num, 'no pixel layer for the number then');
    const numTexts = () => sent.filter((m) => m[0] === 'setText' && m[2] === r._bcText.textRef).map((m) => m[1]);
    assert.deepStrictEqual(numTexts(), ['48']);
    speed = 52; r._bcFrame(Date.now() + 20);
    assert.deepStrictEqual(numTexts(), ['48'], 'not within 80 ms of the last (0.16.7)');
    speed = 56; r._bcFrame(Date.now() + 100);
    assert.deepStrictEqual(numTexts(), ['48', '56'], 'then the newest');
    const valTexts = sent.filter((m) => m[0] === 'setText' && m[2] !== r._bcText.textRef).map((m) => m[1]);
    assert.ok(valTexts.length >= 1 && valTexts[0] === '5', 'the right dial\'s value is GPU text too: ' + JSON.stringify(valTexts));
    const red = sent.filter((m) => m[0] === 'style').pop()[1];
    assert.ok(red[0] === 1 && red[1] < 0.35, 'over the limit: red');
    const gone = [];
    r.cr.drop = (ref) => gone.push(ref);
    const refs = [r._bcText.textRef, r._bcText.fontRef];
    handlers.refused('text', r._bcText.textRef, 'no');
    paint();
    assert.ok(r.layers.bc_num, 'refused: the pixel number again');
    assert.deepStrictEqual(gone, refs, 'and the text layer and its font are dropped');
    r._stopBcFrames();
    console.log('ok   GPU number: atlas matches the pixel number, one setText per change, red over the limit, pixels when refused');
}

// 3d. an arrival the reader has not seen for 20 s is a route that ended
{
    const { ReaderLink } = require(APP + '/reader_link');
    const link = new ReaderLink({ request: async () => ({}) });
    const t0 = 100000;
    link.data = { eta: { arrival: '08:47', duration: '8 min', distance: '3,4 km', at: t0, seen: t0 } };
    assert.ok(link.eta(t0 + 10000), 'seen 10 s ago: shown');
    assert.strictEqual(link.eta(t0 + 25000), null, 'not seen for 25 s: gone');
    assert.ok(link.eta(t0 + 25000, true), 'unless the car itself still knows a route: then it stays, no flip to other numbers');
    link.data = { eta: { arrival: '08:47', at: t0 } };
    assert.ok(link.eta(t0 + 25000), 'an older reader without "seen": as before');
    console.log('ok   reader link: an arrival not seen for 20 s goes');
}

// 3e. 0.16.4: the faces as ETC2 textures (once, cached), the turn's distance and the music's time and fill on the GPU
{
    const etc2 = require(APP + '/etc2');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bc-'));
    const mk = () => {
        const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: dir });
        const sent = [], handlers = {};
        let next = 1;
        r.ClusterRenderCtor = function () {
            return { on: (ev, fn) => { handlers[ev] = fn; }, connect() {}, host() {}, unhost() {}, drop: (ref) => sent.push(['drop', ref]),
                set: (ref, o) => sent.push(['set', ref, o]), image: (o) => { sent.push(['image', o, next]); return next++; },
                pixels: (ref, rects, buf) => { sent.push(['pixels', ref, buf.length, buf]); return true; }, animate: () => 1,
                asset: (o) => { sent.push(['asset', o, next]); return next++; }, effect: (o) => { sent.push(['effect', o, next]); return next++; },
                bind: (ref, name, asset) => sent.push(['bind', ref, name, asset]),
                font: (o) => { sent.push(['font', o]); return next++; }, text: (o) => { sent.push(['text', o, next]); return next++; },
                setText: (ref, t) => sent.push(['setText', t, ref]), textStyle() {} };
        };
        r.connect();
        r.ready = true; r.crTexts = true; r.crHostMask = true; r.crHostLayers = true; r.targets = 'map:1088x440,panel:1920x720,hud:800x480';
        r.slotStatus = { safe: true }; r.canUsePanel = () => true; r._readWazeStatus = () => false; r._readClusterRenderStatus = () => {};
        return { r, sent, handlers };
    };
    const { r, sent, handlers } = mk();
    let speed = 72;
    r.bcLive = () => ({ speedKmh: speed, rpm: 0, hvKw: 10 });
    r.readerLink.data = { turn: { kind: 'left', distance: '300 m', at: Date.now(), seen: Date.now() } };
    const media = { active: true, title: 'T', artist: 'A', totalSec: 200, remainSec: 150, playing: true };
    let now = Date.now();
    const paint = () => r._paintBierCluster({}, { speedKmh: speed, rpm: 0, hvKw: 10 }, 'metric', media, null, null, now);
    paint();
    const assets = sent.filter((m) => m[0] === 'asset');
    assert.ok(assets.length >= 2 && assets.every((a) => a[1].format === 'etc2rgba' && a[1].w === 540 && a[1].h === 540), 'faces as 540 px ETC2 assets');
    const faceUp = sent.filter((m) => m[0] === 'pixels' && assets.some((a) => a[2] === m[1]));
    assert.ok(faceUp.every((m) => m[2] === etc2.etc2Bytes(540, 540)), 'a quarter of the bytes: ' + faceUp.map((m) => m[2]));
    assert.ok(sent.some((m) => m[0] === 'bind' && m[2] === 'u_tex'), 'the effect samples the asset');
    assert.ok(!r.layers.bc_faceL && !r.layers.bc_faceP, 'no image faces then');
    assert.ok(fs.readdirSync(dir).filter((f) => /^bc-face-.*\.etc2$/.test(f)).length >= 2, 'the compressed faces are kept for the next start');
    // the distance counts down on the GPU between readings, every step
    const distRef = sent.find((m) => m[0] === 'text' && m[1].align === 'left')[2];
    const dists = () => sent.filter((m) => m[0] === 'setText' && m[2] === distRef).map((m) => m[1]);
    r.bcSharePath = path.join(dir, 'bier-cluster-now.json');
    for (let i = 0; i < 25; i++) { now += 40; r._bcFrame(now); }          // 1 s at 72 km/h = 20 m
    assert.ok(dists().indexOf('300 m') >= 0 && dists().pop() === '280 m', 'counted down without a new reading: ' + dists().slice(-3));
    // 0.16.8: the same, shared for Bier Route's HUD card
    r._bcFrame(now + 1000);
    const shared = JSON.parse(fs.readFileSync(r.bcSharePath, 'utf8'));
    assert.ok(shared.turn && shared.turn.kind === 'left' && /^2[6-8]0 m$/.test(shared.turn.distance), 'the HUD gets the counted distance: ' + JSON.stringify(shared));
    assert.ok(typeof shared.at === 'number' && 'limit' in shared && 'alert' in shared);
    // the music: a new second moves the fill (a set of its width) and sets the time text, no card pixels
    const musicRef = r.layers.bc_music.ref;
    const before = sent.filter((m) => m[0] === 'pixels' && m[1] === musicRef).length;
    media.remainSec = 140; paint(); media.remainSec = 139; paint();
    assert.strictEqual(sent.filter((m) => m[0] === 'pixels' && m[1] === musicRef).length, before, 'the card is not sent again for a new second');
    const fill = sent.find((m) => m[0] === 'image' && m[1].iw === 4);
    assert.ok(fill && sent.some((m) => m[0] === 'set' && m[1] === fill[2] && typeof m[2].w === 'number'), 'the fill follows by width');
    assert.ok(sent.some((m) => m[0] === 'setText' && m[1] === '1:01 / 3:20'), 'the time as GPU text');
    r._stopBcFrames();
    // a second run finds the faces in the cache: the same bytes, no encoding needed
    const second = mk();
    second.r.bcLive = r.bcLive;
    second.r._paintBierCluster({}, { speedKmh: speed, rpm: 0, hvKw: 10 }, 'metric', null, null, null, now);
    const a1 = faceUp[0][3], a2 = second.sent.find((m) => m[0] === 'pixels' && m[2] === etc2.etc2Bytes(540, 540))[3];
    assert.ok(Buffer.compare(a1, a2) === 0, 'cached faces are the same');
    second.r._stopBcFrames();
    // the renderer rejects a face effect: back to image faces
    const eff = sent.find((m) => m[0] === 'effect' && m[1].fs && /u_tex/.test(m[1].fs));
    handlers.layer(eff[2], 'error', 'refused');
    paint();
    assert.ok(r.layers.bc_faceL && r.layers.bc_faceP, 'refused: image faces again');
    r._stopBcFrames();
    console.log('ok   0.16.4: ETC2 faces (cached, refused -> images), distance counted down on the GPU, music fill by width');
}

// 4. the reader link: limit and alert come from the reader, old answers go
{
    const { ReaderLink } = require(APP + '/reader_link');
    const asked = [];
    // 0.16.6: one 'bier' request answers everything
    const answers = { bier: { eta: { arrival: '02:01', duration: '19 min', distance: '26 km', at: 1000 }, turn: { kind: 'left', distance: '250 m', at: 1000 },
        limit: { kmh: 50, at: 1000 }, alert: { kind: 'camera', distance: '300 m', at: 1000 }, bier: true } };
    const link = new ReaderLink({ request: (c) => { asked.push(c); return Promise.resolve(answers[c]); } });
    link.poll(1000, true, true, true);
    setTimeout(() => {
        assert.deepStrictEqual(asked, ['bier'], 'one request: Bier Cluster\'s lease, and it tells Bier Route to leave the cluster to us');
        assert.strictEqual(link.eta(2000).text, '02:01');
        assert.strictEqual(link.eta(2000).remain, '19 min \u00B7 26 km');
        assert.strictEqual(link.turn(2000).kind, 'left');
        assert.strictEqual(link.turn(9000), null, 'a turn not seen for 6.5 s is gone');
        assert.strictEqual(link.data.bier, true);
        assert.strictEqual(link.limit(2000), 50);
        assert.strictEqual(link.limit(7000), 50, 'a limit is held a while: the reader does not read it on every picture');
        assert.strictEqual(link.limit(22000), null, 'and goes after 20 s without a new reading');
        assert.strictEqual(link.alert(2000).label, 'Flitser');
        assert.strictEqual(link.alert(5000), null);
        const quiet = new ReaderLink({ request: () => { throw new Error('asked'); } });
        quiet.poll(1000, false, false);
        console.log('ok   reader link: asks limit and alert, answers expire, silent when not wanted');
    }, 20);
}
