'use strict';
// Where Cockpit asks cluster-render to put the map: FullView as before, and the small map on top of BMW (0.14.0).
// From the repo root: node test/cockpit/map-host.test.js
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

function renderer() {
    const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mh-')) });
    const calls = [];
    r.cr = { host: (target, o) => calls.push(['host', target, o]), unhost: (t) => calls.push(['unhost', t]), on() {}, drop() {}, set() {}, image: () => 1, pixels() {} };
    r.ready = true; r.crHostMask = true; r.targets = 'map:1088x480,panel:1920x720,hud:800x480';
    return { r, calls };
}

let { r, calls } = renderer();
r._syncMapHost('fullview_dials', 'standard', false, true, 52);
assert.strictEqual(r.hostModeActive, 'fullview_dials');
let o = calls[0][2];
assert.ok(calls[0][0] === 'host' && calls[0][1] === 'panel' && o.w === 1632 && o.h === 668 && o.x === 144 && o.mask_mode === 1, JSON.stringify(o));
console.log('ok   FullView: as before (1632 x 668, masked)');

({ r, calls } = renderer());
r._syncMapHost('small_top', 'standard', false, true, 52);
assert.strictEqual(r.hostModeActive, 'small_top');
o = calls[0][2];
assert.strictEqual(calls[0][1], 'panel');
assert.deepStrictEqual([o.target, o.x, o.y, o.w, o.h, o.src_x, o.src_y, o.src_w, o.src_h], ['map', 416, 120, 1088, 480, 0, 0, 1088, 480], JSON.stringify(o));
assert.ok(o.mask_mode === undefined && o.mask_feather === undefined, 'a plain rectangle');
assert.strictEqual(o.src_h % 8, 0, 'a height packed updates can use');
assert.ok(1088 * 480 < 1632 * 660 / 2, 'fewer than half the bytes of FullView');
r.hostingState = 'live';
assert.strictEqual(r.isMapHostedLive(), true, 'it counts as the map on the cluster (black boxes, speed)');
console.log('ok   small map on top: 1088 x 480 at 416,120 over BMW, no mask');

({ r, calls } = renderer());
r._syncMapHost('small_top', 'standard', false, false, 52);        // the panel not allowed: BMW's own map
assert.strictEqual(r.hostModeActive, 'native');
assert.ok(calls.some((c) => c[0] === 'unhost'), 'nothing hosted');
r._syncMapHost('center_panel', 'standard', false, true, 52);
assert.strictEqual(r.hostModeActive, 'native', 'Center Small Map stays BMW\'s own map under its dials');
console.log('ok   without the panel, or in Center Small Map: BMW\'s own map');
