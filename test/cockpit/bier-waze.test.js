'use strict';
// Bier Cockpit 0.17.0: the choice that was Bier Cluster is now the style "Bier Waze": Waze's small map in BMW's own
// window, BMW's speed and cruise in view (no Cockpit speed, turn card or arrival pill), and the marker that tells Bier
// Route to put the arrival, turn, limit and alerts on the cluster. From the repo root: node test/cockpit/bier-waze.test.js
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
const spec = require(APP + '/app.json');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-'));
const r = new OverlayRenderer({ log: { info() {}, warn() {}, error() {} }, dataDir: dir, mapHostMarkerPath: path.join(dir, 'marker'), bcSharePath: path.join(dir, 'share') });
const calls = [];
let next = 1;
r.cr = { host: (t, o) => calls.push(['host', t, o]), unhost: (t) => calls.push(['unhost', t]), on() {}, drop() {}, set: (ref, o) => calls.push(['set', ref, o]),
    image: (o) => { calls.push(['image', o]); return next++; }, pixels: () => true, text: () => next++, font: () => next++, setText() {}, textStyle() {},
    effect: () => next++, animate: () => next++, asset: () => next++, bind() {} };
r.ready = true; r.connected = true; r.crHostMask = true; r.crHostLayers = true; r.crTexts = true;
r.targets = 'map:1088x480,panel:1920x720,hud:800x480';
r.canUsePanel = () => true; r._readWazeStatus = () => true; r._readClusterRenderStatus = () => false;
const settings = {}; spec.settings.forEach((s) => { settings[s.key] = s.default; });
Object.assign(settings, { mapHostMode: 'bier_cluster', clusterSpeedOverlay: 'on', displayTarget: 'both' });
const model = { units: 'metric', profile: { vehicleType: 'phev' }, telemetry: { speedKmh: 72, rpm: 0, stage: 'D' }, efficiency: {} };
r.render(model, settings, Date.now());

assert.strictEqual(r.bierWaze, true);
assert.strictEqual(r.hostModeActive, 'native', 'the map is Waze in BMW\'s own window (Center Small Map), not hosted by Cockpit');
assert.ok(!calls.some((c) => c[0] === 'host'), 'nothing hosted');
assert.ok(!Object.keys(r.layers).some((k) => /^bc_/.test(k)), 'no Bier Cluster layers: ' + Object.keys(r.layers).filter((k) => /^bc_/.test(k)));
const visible = (n) => r.layers[n] && r.layers[n].visible;
assert.ok(!visible('speed') && !visible('speed_overlay'), 'no Cockpit speed even with "Always show"');
// 0.17.1: the panel is released (Pure Stock): BMW's own right card with its music player shows, no Cockpit readouts
const onPanel = Object.keys(r.layers).filter((k) => r.layers[k] && r.layers[k].visible && r.layers[k].target === 'panel');
assert.deepStrictEqual(onPanel, [], 'no Cockpit readout on the cluster: ' + onPanel);
// 0.17.2: nothing of Cockpit's on the HUD either (there only Bier Route's turn arrow and arrival)
const onHud = Object.keys(r.layers).filter((k) => r.layers[k] && r.layers[k].visible && r.layers[k].target === 'hud');
assert.deepStrictEqual(onHud, [], 'no Cockpit layer on the HUD: ' + onHud);
const marker = JSON.parse(fs.readFileSync(path.join(dir, 'marker'), 'utf8'));
assert.strictEqual(marker.mode, 'bier_waze', 'Bier Route is told the style');
assert.ok(spec.settings.find((s) => s.key === 'mapHostMode').options.some((o) => o[0] === 'bier_cluster' && /Bier Waze/.test(o[1])),
    'the saved value stays bier_cluster, shown as Bier Waze');
console.log('ok   Bier Waze: BMW\'s window with Waze, no Cockpit speed or Bier Cluster, Bier Route told');
