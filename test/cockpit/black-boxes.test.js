'use strict';
// Bier Cockpit's black boxes with a stand-in renderer. Run from the repo root: node test/cockpit/black-boxes.test.js
const assert = require('assert');
const B = require('../../projects/cockpit-plus/apps/id7_cockpit_plus/black_boxes');
const ok = (n) => console.log('ok   ' + n);

const d = B.boxes({});
assert.deepStrictEqual(d.map((b) => b.on), [true, true, false, false]);
assert.deepStrictEqual(d.slice(0, 2).map((b) => b.screen), ['hud', 'hud']);
ok('start: two boxes on the HUD, the speed test box and the cluster box off');

let v = {};
const press = (i, what, n = 1) => { for (let k = 0; k < n; k++) v.blackBoxes = B.change(v, i, what); return B.box(v, i); };
assert.strictEqual(press(0, 'right').x, d[0].x + 10);
assert.strictEqual(press(0, 'wider').w, d[0].w + 20);
assert.strictEqual(press(0, 'taller').h, d[0].h + 10);
let b = press(0, 'left', 200); assert.strictEqual(b.x, 0);
assert.strictEqual(press(0, 'right').x, 10, 'a press back moves at once');
b = press(0, 'wider', 100); assert.ok(b.w === 800 && b.x === 0);
b = press(0, 'narrower', 100); assert.strictEqual(b.w, 20);
assert.deepStrictEqual(press(0, 'reset'), d[0]);
b = press(0, 'screen'); assert.strictEqual(b.screen, 'panel');
b = press(0, 'screen'); assert.deepStrictEqual(b, d[0]);
assert.strictEqual(press(2, 'on').on, true);
assert.ok(B.status(v, 2)[0].indexOf('Box 3 of 4: ON') === 0);
assert.strictEqual(B.box({ blackBoxes: [{ x: 'a', w: -5, screen: 'moon' }] }, 0).screen, 'hud');
ok('menu presses: 10 px moves, sizes, always inside the screen, reset');

const calls = [], handlers = {}, live = new Map();
let ref = 0;
const fake = () => ({
    on: (e, f) => { handlers[e] = f; }, connect: () => handlers.ready(),
    image: (o) => { calls.push(['image', o]); live.set(++ref, o); return ref; },
    pixels: (r, rects, px) => calls.push(['pixels', r, px]),
    set: (r, o) => calls.push(['set', r, o]), drop: (r) => { calls.push(['drop', r]); live.delete(r); }, close: () => {},
});
const layers = new B.BlackBoxes({ log: { warn: (m) => { throw new Error(m); } }, create: fake });
const values = {};
layers.update(values, { hud: false, panel: false });
assert.strictEqual(calls.length, 0);
ok('no map: no boxes, no connection');
layers.update(values, { hud: true, panel: false });
const made = calls.filter((c) => c[0] === 'image').map((c) => c[1]);
assert.strictEqual(made.length, 2);
made.forEach((o) => assert.ok(o.target === 'hud' && o.klass === 'content' && o.z > 0 && o.iw === 4 && o.ih === 4 && o.contend === false, JSON.stringify(o)));
const px = calls.filter((c) => c[0] === 'pixels')[0][2];
assert.strictEqual(px.length, 64);
for (let i = 0; i < 64; i += 4) assert.ok(px[i] === 0 && px[i + 1] === 0 && px[i + 2] === 0 && px[i + 3] === 255);
ok('map on the HUD: two black boxes under the readouts, 64 bytes of pixels each');
calls.length = 0;
for (let i = 0; i < 100; i++) layers.update(values, { hud: true, panel: false });
assert.strictEqual(calls.length, 0);
ok('nothing sent while nothing changes');
values.blackBoxes = B.change(values, 0, 'down'); layers.update(values, { hud: true, panel: false });
assert.ok(calls.length === 1 && calls[0][0] === 'set' && calls[0][2].y === d[0].y + 10);
ok('a move only moves the layer');
calls.length = 0; layers.update(values, { hud: false, panel: true });
assert.strictEqual(calls.filter((c) => c[0] === 'drop').length, 2);
assert.strictEqual(live.size, 0);
ok('map gone from the HUD: the boxes go with it');
layers.update(values, { hud: true, panel: false }); calls.length = 0;
values.enabled = false; layers.update(values, { hud: true, panel: false });
assert.strictEqual(live.size, 0);
ok('Bier Cockpit off: no boxes');
layers.close();

// 0.13.1: the cluster's box also shows while waze-on-cluster has the map itself (Center Small Map: BMW's speed is under it)
const mapState = (hosted, waze) => ({ isMapHostedLive: () => hosted, wazeShowing: waze });
assert.strictEqual(B.mapOnCluster(mapState(true, false)), true, 'FullView: hosted by Cockpit');
assert.strictEqual(B.mapOnCluster(mapState(false, true)), true, 'Center Small Map: shown by waze-on-cluster');
assert.strictEqual(B.mapOnCluster(mapState(false, false)), false, 'no map: no box');
assert.strictEqual(B.mapOnCluster(null), false);
console.log('ok   the cluster box also shows over the map that waze-on-cluster shows itself');
