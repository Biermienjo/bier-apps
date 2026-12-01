'use strict';
/* Side View on a PC: node test/side-view/side-view.test.js
 * The camera's place on the cluster, the turn signals' 1.5 s hold, and what the app sends the camera unit and the
 * camera tool (both stood in for here). */
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const APP = path.join(__dirname, '../../projects/side-view/apps/amn_sideview');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-'));
process.env.SIDEVIEW_CAM_SOCK = path.join(dir, 'ctl.sock');
process.env.SIDEVIEW_COOKIES = path.join(dir, 'cookies');
process.env.SIDEVIEW_WOC_SOCK = path.join(dir, 'woc.sock');      // not there until the HUD tests
process.env.SIDEVIEW_HUD_FLAG = path.join(dir, 'hud-paused');
const camrect = require(APP + '/cam/camrect');
const { Indicators } = require(APP + '/signal/indicators');
const { Camera } = require(APP + '/cam/camera');
// camframe.js asks for the kit and camrect as the installed app lays them out (side by side)
const Module = require('module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
    if (req === './kit/canvas' || req === './kit/cluster_render') req = path.join(APP, '../../kit/runtime', req.slice(6));
    if (req === './camrect') req = APP + '/cam/camrect';
    return resolve.call(this, req, ...rest);
};
const { CamFrame, draw, strips } = require(APP + '/cluster/camframe');

const ok = (name) => console.log('ok  ' + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the camera's place
assert.strictEqual(camrect.text(camrect.rect(undefined, undefined, undefined)), '624,174,672,252');
const conf = fs.readFileSync(path.join(APP, '../../tools/amn-sideview-cam/amn-sideview-cam.conf'), 'utf8');
assert.ok(/^map_rect = 624,174,672,252$/m.test(conf) && /^target = panel$/m.test(conf));
assert.strictEqual(camrect.rect(800, 10, -10).x, 570);
assert.strictEqual(camrect.rect(800, 10, -10).y, 140);
for (const w of [0, 481, 799, 1440, 99999]) {
    for (const d of [-5000, 0, 5000]) {
        const r = camrect.rect(w, d, d);
        assert.ok(r.x >= camrect.PAD && r.y >= camrect.PAD && r.x + r.w + camrect.PAD <= 1920 && r.y + r.h + camrect.BAR <= 720 &&
            r.w % 4 === 0 && r.h % 4 === 0, JSON.stringify(r));      // the frame inside the panel too
    }
}
let m = camrect.move(800, 5000, 0, 1, 0);                 // against the right edge
assert.strictEqual(camrect.rect(800, camrect.move(800, m.dx, m.dy, -1, 0).dx, 0).x, 1920 - 800 - camrect.PAD - 10);
ok('camera place: default, moves of 10 px, always inside the cluster');

// 0.9.0: squarer shapes keep the height and the centre, and are narrower
assert.strictEqual(camrect.text(camrect.rect(672, 0, 0, 'wide')), '624,174,672,252');
assert.strictEqual(camrect.text(camrect.rect(672, 0, 0, '4:3')), '792,174,336,252');
assert.strictEqual(camrect.text(camrect.rect(672, 0, 0, 'square')), '834,174,252,252');
assert.strictEqual(camrect.text(camrect.rect(672, 0, 0, '16:9')), '736,174,448,252');
assert.strictEqual(camrect.text(camrect.rect(672, 0, 0, 'nonsense')), '624,174,672,252');
for (const s of Object.keys(camrect.SHAPES)) for (const w of [480, 512, 704, 1440]) for (const d of [-5000, 5000]) {
    const r = camrect.rect(w, d, d, s);
    assert.ok(r.w % 4 === 0 && r.h % 4 === 0 && r.h === camrect.width(w) * 3 / 8 && r.x >= camrect.PAD && r.x + r.w + camrect.PAD <= 1920 &&
        r.y >= camrect.PAD && r.y + r.h + camrect.BAR <= 720, s + ' ' + JSON.stringify(r));
}
ok('camera shapes: same height, narrower, inside the cluster');

// the signals: held 1.5 s, nothing for hazards
const D = new Indicators();
D.feed({ controlIndicateDirection: 1 }, 1000);
assert.strictEqual(D.side(1000, 1500), 'left');
D.feed({ controlIndicateDirection: 0, activeFunctionIndicateDirection: 0 }, 3000);
assert.strictEqual(D.side(4500, 1500), 'left');
assert.strictEqual(D.side(4501, 1500), null);
D.feed({ controlIndicateDirection: 2 }, 5000);
assert.strictEqual(D.side(5000, 1500), 'right');
D.feed({ controlIndicateDirection: 8 }, 6000);
assert.strictEqual(D.side(6000, 1500), null);
ok('signals: the side, 1.5 s hold, hazards nothing');

(async () => {
    // a stand-in camera tool and camera unit
    const sent = [];
    const server = net.createServer((s) => s.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => sent.push(JSON.parse(l)))));
    await new Promise((r) => server.listen(process.env.SIDEVIEW_CAM_SOCK, r));
    const calls = [];
    let handlers, cookie = 7;
    const ctx = { signals: {
        watch: (i, n, h) => { handlers = h; return Promise.resolve({ proxy: {}, available: true }); },
        call: (p, method, args) => { calls.push([method, args]); return Promise.resolve(method === 'clientAttach' ? { cookie: cookie++ } : {}); },
    } };
    let rect = camrect.text(camrect.rect(800, 0, 0));
    const cam = new Camera({ ctx, log: { info() {}, warn() {} }, rect: () => rect });
    cam.start();
    handlers && handlers.cameraProxyState('CAMERA_READY');
    await sleep(700);
    handlers.cameraProxyState('CAMERA_READY');
    assert.ok(sent.some((x) => x.cmd === 'rect' && x.rect === '560,150,800,300'));
    assert.ok(!sent.some((x) => x.cmd === 'cluster' && x.on === '1'));
    ok('start: the place sent, nothing on the cluster without a signal');

    const unit = (application, perspective) => handlers.currentState({ application, mode: 'MODE_MOSAIK', perspective });
    const lastCluster = () => sent.filter((x) => x.cmd === 'cluster').pop().on;
    cam.set('left');
    await sleep(30);
    unit('DR_ACTIVE', 3);
    await sleep(30);                                       // well under the 500 ms tick
    assert.strictEqual(lastCluster(), '1');
    ok('left: view 3 asked, picture on as soon as the unit confirms');

    cam.set(null);
    await sleep(300);                                      // the fade out first
    assert.strictEqual(lastCluster(), '0');
    unit('DR_STANDBY', 3);
    await sleep(700);
    // the next signal, with the unit slow to leave standby: no new claim
    const attaches = () => calls.filter((c) => c[0] === 'clientAttach').length;
    const before = attaches();
    cam.set('right');
    await sleep(30);
    unit('DR_STANDBY', 3);
    await sleep(1400);
    assert.strictEqual(attaches(), before);
    unit('DR_ACTIVE', 4);
    await sleep(30);
    assert.strictEqual(lastCluster(), '1');
    ok('right from standby: view 4, no new claim while the unit wakes');

    // the unit restarts while nothing is asked: a new claim
    cam.set(null);
    await sleep(50);
    handlers.cameraProxyState('CAMERA_INITIALIZING');
    await sleep(1600);
    handlers.cameraProxyState('CAMERA_READY');
    await sleep(700);
    assert.strictEqual(attaches(), before + 1);
    ok('a restart while idle: the claim made afresh');

    rect = camrect.text(camrect.rect(800, 10, 0));
    cam.place();
    await sleep(30);
    assert.ok(sent.some((x) => x.cmd === 'rect' && x.rect === '570,150,800,300'));
    ok('a move goes to the tool at once');

    await cam.close(500);
    server.close();
    await hudTests(ctx);
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

/* The HUD map paused for the camera: a stand-in waze-on-cluster (one client at a time, as the real one) and camera
 * tool, both writing into one ordered log. */
async function hudTests(ctx) {
    const { RESTORE_MS } = require(APP + '/cam/hudpause');
    const events = [];
    let hud = 1, owner = null, tool = null;
    const woc = net.createServer((s) => {
        if (owner) { s.end(JSON.stringify({ ev: 'status', state: 'error', reason: 'busy' }) + '\n'); events.push('woc busy'); return; }
        owner = s;
        s.write(JSON.stringify({ ev: 'status', state: 'showing', hud }) + '\n');
        s.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => { const m = JSON.parse(l); assert.strictEqual(m.cmd, 'hud'); hud = Number(m.on); events.push('hud ' + m.on); }));
        s.on('end', () => { owner = null; s.end(); });
        s.on('error', () => { owner = null; });
    });
    await new Promise((r) => woc.listen(process.env.SIDEVIEW_WOC_SOCK, r));
    try { fs.unlinkSync(process.env.SIDEVIEW_CAM_SOCK); } catch (e) { /* gone with the server */ }
    const cams = net.createServer((s) => {
        tool = s;
        s.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => { const m = JSON.parse(l); if (m.cmd === 'cluster') events.push('cluster ' + m.on); }));
    });
    await new Promise((r) => cams.listen(process.env.SIDEVIEW_CAM_SOCK, r));
    let handlers;
    const ctx2 = { signals: { watch: (i, n, h) => { handlers = h; return Promise.resolve({ proxy: {}, available: true }); }, call: ctx.signals.call } };
    let pauseSetting = true;
    const make = () => new Camera({ ctx: ctx2, log: { info() {}, warn() {} }, pauseHud: () => pauseSetting });
    let cam = make();
    cam.start();
    await sleep(100);
    handlers.cameraProxyState('CAMERA_READY');
    await sleep(600);
    const unit = (application, perspective) => handlers.currentState({ application, mode: 'MODE_MOSAIK', perspective });
    const since = () => events.splice(0).filter((e) => e !== 'cluster 0');
    since();

    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(60);
    assert.deepStrictEqual(since(), ['hud 0', 'cluster 1']);
    ok('signal: the HUD map off, then the camera on');

    events.length = 0;
    cam.set(null); await sleep(300);
    assert.deepStrictEqual(events, ['cluster 0']);
    await sleep(RESTORE_MS + 200);
    assert.deepStrictEqual(since(), ['hud 1']);
    assert.ok(!fs.existsSync(process.env.SIDEVIEW_HUD_FLAG));
    ok('signal gone: the camera off at once, the HUD map back after it');

    unit('DR_STANDBY', 3);
    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(60);
    cam.set(null); await sleep(300); cam.set('left'); await sleep(RESTORE_MS + 300);
    assert.deepStrictEqual(since().filter((e) => e.indexOf('hud') === 0), ['hud 0']);
    ok('blinking again at once: the HUD map stays off, no flapping');

    // the renderer refuses the layer (the buffer not free yet): off and on again
    events.length = 0;
    tool.write(JSON.stringify({ ev: 'status', state: 'error', reason: 'too many video buffers on the display' }) + '\n');
    await sleep(700);
    assert.deepStrictEqual(events, ['cluster 0', 'cluster 1']);
    assert.ok(cam.view().text.indexOf('too many video buffers') >= 0);
    ok('a refused camera layer is asked again');
    tool.write(JSON.stringify({ ev: 'status', state: 'showing' }) + '\n');

    // the app stops while the map is paused
    events.length = 0;
    await cam.close(1500);
    await sleep(100);                                      // the stand-in reads the command a tick later
    assert.strictEqual(hud, 1, JSON.stringify(events));
    ok('the app stopping gives the HUD map back');

    // a HUD map the owner had off stays off
    hud = 0; cam = make(); cam.start(); await sleep(700); handlers.cameraProxyState('CAMERA_READY'); await sleep(600); events.length = 0;
    cam.set('right'); await sleep(60); unit('DR_ACTIVE', 4); await sleep(60);
    cam.set(null); await sleep(RESTORE_MS + 200);
    assert.deepStrictEqual(since(), ['cluster 1']);
    assert.strictEqual(hud, 0);
    ok('a HUD map that was off stays off');

    // the Maps app holds the map tool: the camera does not wait for it
    hud = 1; unit('DR_STANDBY', 4);
    const holder = net.connect(process.env.SIDEVIEW_WOC_SOCK); await sleep(100); events.length = 0;
    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(100);
    assert.ok(events.indexOf('cluster 1') >= 0 && events.indexOf('hud 0') < 0);
    holder.end(); await sleep(700);
    assert.ok(events.indexOf('hud 0') >= 0);
    ok('map tool in use: the camera goes on, the HUD map pauses once it is free');
    cam.set(null); await sleep(RESTORE_MS + 300);
    assert.strictEqual(hud, 1);

    // a copy of the app killed while paused: the next start gives the map back
    await cam.close(500);
    hud = 0; fs.writeFileSync(process.env.SIDEVIEW_HUD_FLAG, '1');
    cam = make(); await sleep(400);
    assert.strictEqual(hud, 1);
    ok('after a crash the HUD map comes back at the next start');
    await cam.close(500);

    // the switch off: the map tool is left alone
    pauseSetting = false; events.length = 0; cam = make(); cam.start(); await sleep(700); handlers.cameraProxyState('CAMERA_READY'); await sleep(600); events.length = 0;
    unit('DR_STANDBY', 3); cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(100);
    assert.deepStrictEqual(since(), ['cluster 1']);
    ok('switch off: the HUD map left alone');
    await cam.close(500);

    // the frame follows the picture: on when the tool shows it, off the moment the camera is asked off
    const pictures = [];
    hud = 0; cam = new Camera({ ctx: ctx2, log: { info() {}, warn() {} }, onPicture: (s) => pictures.push(s) });
    cam.start(); await sleep(700); handlers.cameraProxyState('CAMERA_READY'); await sleep(600);
    unit('DR_STANDBY', 3); cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(100);
    assert.deepStrictEqual(pictures, []);
    tool.write(JSON.stringify({ ev: 'status', state: 'showing' }) + '\n'); await sleep(60);
    cam.set(null); await sleep(300);
    assert.deepStrictEqual(pictures, ['left', null]);
    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(60);
    assert.deepStrictEqual(pictures, ['left', null], 'an old "showing" does not bring the frame back');
    ok('frame: with the picture, gone with it');
    await cam.close(500);
    await fadeTests(ctx2, () => handlers, unit, () => tool, process.env.SIDEVIEW_CAM_SOCK, cams);
    cams.close(); woc.close();
    frameTests();
}

/* The fade: invisible before the picture, up once the tool shows it, down before the cluster goes off. */
async function fadeTests(ctx2, handlersNow, unit, toolNow, sock, server) {
    const log = [];
    server.removeAllListeners('connection');
    let tool = null;
    server.on('connection', (s) => {
        tool = s;
        s.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => {
            const m = JSON.parse(l);
            if (m.cmd === 'cluster') log.push('cluster ' + m.on);
            if (m.cmd === 'opacity') log.push(+m.v);
        }));
    });
    const alphas = [];
    const cam = new Camera({ ctx: ctx2, log: { info() {}, warn() {} }, pauseHud: () => false, onAlpha: (a) => alphas.push(a) });
    cam.start(); await sleep(700); handlersNow().cameraProxyState('CAMERA_READY'); await sleep(600);
    const status = (state) => tool.write(JSON.stringify({ ev: 'status', state }) + '\n');
    unit('DR_STANDBY', 3); log.length = 0; alphas.length = 0;
    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(80);
    await sleep(150);
    assert.deepStrictEqual(log.filter((x) => x !== 'cluster 0'), [0, 'cluster 1', 50, 100], 'up at once, without waiting for the tool');
    ok('fade in: 0.1 s from the moment the cluster goes on');
    status('showing'); await sleep(60);
    assert.ok(cam.timing && cam.timing.unit !== null && cam.timing.picture !== null && cam.timing.picture >= cam.timing.unit, JSON.stringify(cam.timing));
    ok('the time to the picture is measured');

    log.length = 0; cam.set(null); await sleep(60);
    assert.ok(log.length && log.indexOf('cluster 0') < 0, 'still on while fading');
    await sleep(300);
    assert.deepStrictEqual(log, [75, 50, 25, 0, 'cluster 0']);
    assert.strictEqual(alphas[alphas.length - 1], 0);
    ok('fade out: down, then the cluster off');

    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(60); status('showing'); await sleep(350);
    log.length = 0; cam.set(null); await sleep(50); cam.set('left'); await sleep(400);
    assert.ok(log.indexOf('cluster 0') < 0 && log[log.length - 1] === 100, JSON.stringify(log));
    ok('blinking again while fading out: up again, never off');

    cam.set(null); await sleep(350); log.length = 0;
    cam.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(1100);
    assert.strictEqual(log[log.length - 1], 100, JSON.stringify(log));
    ok('no word from the tool: visible all the same');
    await cam.close(500);

    // 0.9.0: a squarer camera: the tool told which side to keep, before the picture goes on
    const said = [];
    server.removeAllListeners('connection');
    server.on('connection', (s) => s.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => {
        const m = JSON.parse(l); if (m.cmd === 'cluster') said.push('cluster ' + m.on); if (m.cmd === 'crop') said.push('crop ' + m.v);
    })));
    let square = true;
    const cam3 = new Camera({ ctx: ctx2, log: { info() {}, warn() {} }, pauseHud: () => false, crop: (side) => (square && side ? side : 'off') });
    cam3.start(); await sleep(700); handlersNow().cameraProxyState('CAMERA_READY'); await sleep(600);
    unit('DR_STANDBY', 3); said.length = 0;
    cam3.set('left'); await sleep(60); unit('DR_ACTIVE', 3); await sleep(100);
    assert.deepStrictEqual(said.filter((x) => x !== 'cluster 0'), ['crop left', 'cluster 1']);
    said.length = 0; cam3.set('right'); await sleep(60); unit('DR_ACTIVE', 4); await sleep(100);
    assert.ok(said.indexOf('crop right') >= 0 && said.indexOf('crop left') < 0, JSON.stringify(said));
    square = false; said.length = 0; await sleep(600);
    assert.deepStrictEqual(said.filter((x) => /crop/.test(x)), ['crop off'], 'wide again: the whole picture');
    ok('squarer camera: left signal keeps the left part, right the right');
    await cam3.close(500);
}

function frameTests() {
    const r = { x: 560, y: 150, w: 800, h: 300 };
    const img = draw(r, 'left', null);
    const alpha = (x, y) => img.d[(y * img.w + x) * 4 + 3];
    assert.strictEqual(alpha(414, 164), 0, 'the picture is clear');
    assert.strictEqual(alpha(0, 0), 0, 'the card has round corners');
    assert.strictEqual(alpha(11, 11), 255, "the video's square corner is covered");
    assert.strictEqual(alpha(414, 340), 255, 'the bar is solid');
    // the four strips leave out only clear pixels
    const parts = Object.keys(strips(r)).map((k) => strips(r)[k]);
    for (let y = 0; y < img.h; y++) {
        for (let x = 0; x < img.w; x++) {
            const n = parts.filter((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h).length;
            assert.ok(n === 1 || (n === 0 && alpha(x, y) === 0), x + ',' + y + ' in ' + n);
        }
    }
    ok('frame: clear window, covered corners, strips complete');

    const calls = [], handlers = {};
    let ref = 0;
    class Fake {
        on(e, f) { handlers[e] = f; }
        connect() { handlers.ready(); }
        image(o) { calls.push(['image', o]); return ++ref; }
        pixels(id, rects, d) { calls.push(['pixels', id, d.length]); }
        set(id, o) { calls.push(['set', id, o.visible]); }
        drop(id) { calls.push(['drop', id]); }
        close() {}
    }
    const f = new CamFrame({ log: { warn: (m) => { throw new Error(m); } }, app: 'x', load: () => ({ ClusterRender: Fake }) });
    const of = (kind) => calls.filter((c) => c[0] === kind);
    f.place(r); f.show(null);
    for (let i = 0; i < 100; i++) f.place({ x: r.x, y: r.y, w: r.w, h: r.h });
    assert.strictEqual(calls.length, 0, 'no signal: no layers, nothing sent');
    f.show('left');
    const made = of('image').map((c) => c[1]);
    assert.strictEqual(made.length, 4);
    made.forEach((o) => assert.ok(o.target === 'panel' && o.klass === 'alert' && o.z === 1000 && o.visible === false && o.iw === o.w && o.ih === o.h &&
        o.x >= 0 && o.y >= 0 && o.x + o.w <= 1920 && o.y + o.h <= 720, JSON.stringify(o)));
    assert.strictEqual(of('set').filter((c) => c[2] === true).length, 4);
    calls.length = 0; f.place(r);
    assert.strictEqual(calls.length, 0, 'shown and unmoved: nothing sent');
    calls.length = 0; f.show('right');
    assert.ok(of('image').length === 0 && of('pixels').length === 1, 'only the bar is sent again');
    calls.length = 0; f.place({ x: 570, y: 150, w: 800, h: 300 });
    assert.ok(of('drop').length === 4 && of('image').length === 4);
    calls.length = 0; f.show(null);
    assert.strictEqual(of('drop').length, 4, 'camera gone: the memory given back');
    ok('frame: no layers or messages without a signal, given back after it');
    f.close();
}
