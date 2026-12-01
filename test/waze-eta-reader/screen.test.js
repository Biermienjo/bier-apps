'use strict';
// Bier Route's screen, recorded as in the car: every setting of every part can be reached and stays within its
// bounds. From the repo root: node test/waze-eta-reader/screen.test.js [folder for pictures]
const assert = require('assert');
const fs = require('fs');
const zlib = require('zlib');
const Module = require('module');
const path = require('path');
const KIT = path.join(__dirname, '../../projects/sound-drive/kit/runtime');
const resolve = Module._resolveFilename, load = Module._load;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    return resolve.call(this, req, ...rest);
};
let app;
Module._load = function (req) { if (req === './kit/mgu') return { run: (a) => { app = a; } }; return load.apply(this, arguments); };
require('../../projects/sound-drive/apps/waze_eta_ro/main.js');
const { Canvas } = require(path.join(KIT, 'canvas'));
const record = require(path.join(KIT, 'record'));
const spec = require('../../projects/sound-drive/apps/waze_eta_ro/app.json');
assert.strictEqual(spec.screens.length, 1);
assert.strictEqual(spec.screens[0].kind, 'canvas');

const values = {}; spec.settings.forEach((s) => { values[s.key] = s.default; });
const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; }, onChange() {} };
let current = null, cleared = 0;
const preview = { selected: () => current, current: () => current && current.value, stop: () => { current = null; },
    toggle: (s) => { current = current === s ? null : s; } };
const state = { ready: true, clusterVisible: true, frames: { count: 12, mb: 9 }, speed: 57.2,
    data: { unknown: 3, code: 'live', eta: { arrival: '16:28', duration: '12 min', distance: '6 km' }, turn: { kind: 'left', distance: '70 m' }, limit: { kmh: 50, at: Date.now() } } };
let unknownCleared = 0;
const background = { preview, snapshot: () => state, keptFrames() {}, clearFrames: () => { cleared++; }, clearUnknown: () => { unknownCleared++; } };

let draw, targets = {}, shot, recorded;
const bar = {}, hidden = [];
const ctx = { app: { on() {} }, settings, background, log: { error: assert.fail, warn() {}, info() {} }, theme: () => ({}),
    ui: { onClick: (id, f) => { bar[id] = f; }, onVisible: (f) => { ctx.visible = f; }, image: async (n, cv) => { recorded = cv; } },
    hideButton: (id) => hidden.push(id), loop: (n, fps, f) => { draw = f; },
    canvas: (w, h) => { const c = new record.Recorder(w, h); c.own = true; targets = {};
        c.target = (x, y, tw, th, run, key) => { targets[key] = { run, x, y, w: tw, h: th }; return c; }; return c; } };
app.start(ctx);
const out = process.argv[2];
function png(name) {
    if (!out) return;
    shot = new Canvas(recorded.w, recorded.h); record.play(recorded.words(), shot);
    const w = recorded.w, h = recorded.h, raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) Buffer.from(shot.d.buffer, shot.d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
    const crc = (b) => { let n = 0xffffffff; for (const x of b) { let c = (n ^ x) & 255; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return (n ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const b = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const redraw = async () => { await draw(); };
const tap = async (key) => { await redraw(); assert.ok(targets[key], 'no target ' + key + ' (have ' + Object.keys(targets).join(' ') + ')'); targets[key].run(); await redraw(); };
const onScreen = () => Object.keys(targets).forEach((k) => { const t = targets[k]; assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= 1600 && t.y + t.h <= 540, 'off screen ' + k + ' ' + JSON.stringify(t)); });

(async () => {
    await redraw(); png('route-overview'); onScreen();
    assert.ok(recorded.atlases.size > 0, 'there is text');
    const was = values.hud;
    await tap('quick_WE'); assert.strictEqual(values.hud, !was, 'a part switched from the overview');
    await tap('quick_WE');
    console.log('ok   overview: what is read, and every part on or off');
    const KEYS = { WE: ['hud', 'x', 'y', 'size'], WE_CL: ['cluster', 'clusterX', 'clusterY', 'clusterSize'], WE_TH: ['turnHud', 'turnHudX', 'turnHudY', 'turnHudSize'],
        WE_TC: ['turnCluster', 'turnClusterX', 'turnClusterY', 'turnClusterSize'], WE_LH: ['limitHud', 'limitHudX', 'limitHudY', 'limitHudSize'], WE_LC: ['limitCluster', 'limitClusterX', 'limitClusterY', 'limitClusterSize'],
        WE_AH: ['alertHud', 'alertHudX', 'alertHudY', 'alertHudSize'], WE_AC: ['alertCluster', 'alertClusterX', 'alertClusterY', 'alertClusterSize'] };
    for (const [rail, rows] of [['arrival', ['WE', 'WE_CL']], ['turns', ['WE_TH', 'WE_TC']], ['speed', ['WE_LH', 'WE_LC']], ['alerts', ['WE_AH', 'WE_AC']]]) {
        await tap('rail_' + rail); png('route-' + rail); onScreen();
        for (const row of rows) {
            const [on, kx, ky, ks] = KEYS[row];
            values[on] = false;
            const x = values[kx];
            await tap('RIGHT_' + row); assert.strictEqual(values[kx], x, row + ': off and no demo: does not move');
            await tap('on_' + row); assert.strictEqual(values[on], true);
            await tap('RIGHT_' + row); assert.strictEqual(values[kx], x + 10, row);
            await tap('LEFT_' + row); assert.strictEqual(values[kx], x, row);
            const y = values[ky];
            await tap('DOWN_' + row); assert.strictEqual(values[ky], y + 10, row);
            await tap('UP_' + row); await tap('RIGHT_' + row); await tap('RESET_' + row);
            assert.ok(values[kx] !== x + 10 || x === x + 10, row + ': reset');
            for (let i = 0; i < 14; i++) await tap('size_' + row + '_plus');
            assert.strictEqual(values[ks], /WE_CL|WE_TC|WE_LC|WE_AC/.test(row) ? 10 : 6, row + ': the HUD stops at 130 %, the cluster at 200 %');
            for (let i = 0; i < 14; i++) await tap('size_' + row + '_minus');
            assert.strictEqual(values[ks], 0, row);
            for (let i = 0; i < 300; i++) targets['LEFT_' + row].run();
            const edge = values[kx]; await tap('LEFT_' + row); assert.strictEqual(values[kx], edge, row + ': held on the screen');
            await tap('demo0_' + row); assert.ok(current && current.part.row === row, row + ': demo');
        }
        await tap('demo_stop'); assert.strictEqual(current, null);
    }
    await tap('rail_turns'); await tap('demo5_WE_TC'); assert.strictEqual(current.value.kind, 'fork-right');
    ctx.visible('MAIN', false); assert.strictEqual(current, null, 'closing the screen ends the demo');
    console.log('ok   every part: on, size, 10 px moves, reset, held on screen, demos');
    await tap('rail_frames'); png('route-frames'); onScreen();
    await tap('collect_clear'); assert.strictEqual(cleared, 1);
    await tap('unknown_clear'); assert.strictEqual(unknownCleared, 1);
    await tap('collect'); assert.strictEqual(values.collect, true);
    await redraw(); assert.ok(!targets.collect_clear, 'no deleting while keeping');
    console.log('ok   frame collector page');
    Object.keys(KEYS).forEach((r) => { values[KEYS[r][0]] = false; });
    bar.BTN_SPEED(); assert.ok(values.limitHud && values.limitCluster); bar.BTN_SPEED(); assert.ok(!values.limitHud && !values.limitCluster);
    assert.deepStrictEqual(hidden.sort(), spec.screens[0].buttons.map((b) => b[0]).sort());
    console.log('ok   bar buttons for a screen without touch');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
