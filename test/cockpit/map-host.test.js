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

// 0.14.3: BMW's own map window's contour (mask mode 3, no pocket for BMW's speed), the host as FullView's
({ r, calls } = renderer());
r.mapMaskOverride = 3;
r._syncMapHost('fullview_dials', 'standard', false, true, 52);
o = calls[0][2];
assert.ok(o.x === 144 && o.w === 1632 && o.h === 668, 'the same host as FullView: ' + JSON.stringify(o));
assert.strictEqual(o.mask_mode, 3, 'the contour of BMW\'s map window, without the pocket for its speed');
({ r, calls } = renderer());
r.crHostMask = false; r.mapMaskOverride = 3;
r._syncMapHost('fullview_dials', 'standard', false, true, 52);
assert.ok(!calls.some((c) => c[0] === 'host'), 'a renderer without masks: no host at all, BMW\'s own map');
console.log('ok   map in BMW\'s window shape: FullView\'s host with mask mode 3');
