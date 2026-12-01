'use strict';
// Where Cockpit asks cluster-render to put the map: FullView, and BMW's own map when the panel is not allowed or in Center Small Map.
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
r._syncMapHost('fullview_dials', 'standard', false, false, 52);   // the panel not allowed: BMW's own map
assert.strictEqual(r.hostModeActive, 'native');
assert.ok(calls.some((c) => c[0] === 'unhost'), 'nothing hosted');
r._syncMapHost('center_panel', 'standard', false, true, 52);
assert.strictEqual(r.hostModeActive, 'native', 'Center Small Map stays BMW\'s own map under its dials');
console.log('ok   without the panel, or in Center Small Map: BMW\'s own map');

// 0.14.4: FullView Lite: FullView's mask and shape, only the part that shows is sent, at the same scale
({ r, calls } = renderer());
r.mapLite = true;
r._syncMapHost('fullview_dials', 'standard', false, true, 52);
o = calls[0][2];
assert.strictEqual(o.mask_mode, 1, 'the same mask as FullView');
assert.ok(o.x >= 380 && o.x + o.w <= 1510 && o.y >= 100 && o.y + o.h <= 620, 'the part between the dials: ' + JSON.stringify(o));
assert.ok(Math.abs(o.w / o.src_w - 1632 / 1088) < 0.02, 'the same scale across as FullView (1.5)');
assert.ok(Math.abs(o.h / o.src_h - 668 / 440) < 0.03, 'the same scale down as FullView');
// the map point at panel (x, y) is the same in both: FullView x = 144 + sx * 1.5 and Lite x = o.x + (sx - src_x) * 1.5
const full = renderer(); full.r._syncMapHost('fullview_dials', 'standard', false, true, 52); const f = full.calls[0][2];
const fx = (sx) => f.x + (sx - f.src_x) * f.w / f.src_w, lx = (sx) => o.x + (sx - o.src_x) * o.w / o.src_w;
assert.ok(Math.abs(fx(500) - lx(500)) <= 2 && Math.abs(fx(300) - lx(300)) <= 2, 'the map does not move');
assert.ok(o.w * o.h < 0.6 * f.w * f.h, 'about half the pixels of FullView: ' + Math.round(o.w * o.h / (f.w * f.h) * 100) + ' %');
assert.strictEqual(o.src_h % 8, 0);
console.log('ok   FullView Lite: the same mask and scale, ' + Math.round(o.w * o.h / (f.w * f.h) * 100) + ' % of FullView\'s pixels');
