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
const camrect = require(APP + '/cam/camrect');
const { Indicators } = require(APP + '/signal/indicators');
const { Camera } = require(APP + '/cam/camera');

const ok = (name) => console.log('ok  ' + name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the camera's place
assert.strictEqual(camrect.text(camrect.rect(undefined, undefined, undefined)), '560,150,800,300');
const conf = fs.readFileSync(path.join(APP, '../../tools/amn-sideview-cam/amn-sideview-cam.conf'), 'utf8');
assert.ok(/^map_rect = 560,150,800,300$/m.test(conf) && /^target = panel$/m.test(conf));
assert.strictEqual(camrect.rect(800, 10, -10).x, 570);
assert.strictEqual(camrect.rect(800, 10, -10).y, 140);
for (const w of [0, 481, 799, 1440, 99999]) {
    for (const d of [-5000, 0, 5000]) {
        const r = camrect.rect(w, d, d);
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1920 && r.y + r.h <= 720 && r.w % 4 === 0 && r.h % 4 === 0, JSON.stringify(r));
    }
}
let m = camrect.move(800, 5000, 0, 1, 0);                 // against the right edge
assert.strictEqual(camrect.rect(800, camrect.move(800, m.dx, m.dy, -1, 0).dx, 0).x, 1920 - 800 - 10);
ok('camera place: default, moves of 10 px, always inside the cluster');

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
    await sleep(30);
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
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
