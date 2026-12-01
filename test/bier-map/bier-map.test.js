'use strict';
// Bier Map's screen with the real controller against stand-in waze-on-cluster sockets, drawn as in the car.
// From the repo root: node test/bier-map/bier-map.test.js [folder for pictures]
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const APP = path.join(__dirname, '../../projects/sound-drive/apps/robertn_waze_cluster');
const KIT = path.join(__dirname, '../../projects/sound-drive/kit/runtime');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    return resolve.call(this, req, ...rest);
};
const { WazeClusterControl } = require(path.join(APP, 'waze_cluster_control'));
const { LogsControl } = require(path.join(APP, 'logs_control'));
const { ProfileSync, sessionReader, FIELD } = require(path.join(APP, 'profile_sync'));
const { profileBuilders } = require(path.join(APP, 'profile_proxy'));
const { createScreen, CONFIRM_MS } = require(path.join(APP, 'screen'));
const record = require(path.join(KIT, 'record'));
const { Canvas } = require(path.join(KIT, 'canvas'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the controller's code is upstream's, byte for byte
const UP = path.join(__dirname, '../../projects/maps-on-cluster/apps/robertn_waze_cluster/src');
['waze_cluster_control', 'logs_control', 'profile_sync', 'i18n', 'locales', 'qr', 'qrcodegen'].forEach((f) =>
    assert.ok(fs.readFileSync(path.join(APP, f + '.js')).equals(fs.readFileSync(path.join(UP, f + '.js'))), f));
console.log('ok   the map controls are upstream\'s code, unchanged');

(async () => {
    // the profile reader over the kit's signals
    let onEvent = null;
    const signals = { proxy: async (iface, instance) => { assert.strictEqual(iface, 'de.bmw.infotainment.personalization.SessionManager');
        assert.strictEqual(instance, iface); return { getValue: async (f) => { assert.strictEqual(f, FIELD); return { [FIELD]: 'driver-1' }; } }; },
        on: async (p, name, cb) => { assert.strictEqual(name, 'currentUserOnChange'); onEvent = cb; } };
    const read = sessionReader(profileBuilders(signals, console, FIELD, 'currentUserOnChange'), { info() {}, warn() {} });
    const seen = []; read.watch((id) => seen.push(id));
    assert.strictEqual(await read(), 'driver-1');
    await wait(10);
    onEvent({ [FIELD]: 'driver-2' });
    assert.deepStrictEqual(seen, ['driver-2']);
    console.log('ok   the driver profile is read and its changes heard through the kit');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-'));
    const sent = { ctl: [], patch: [], logs: [] }, links = {};
    const servers = ['ctl', 'patch', 'logs'].map((name) => {
        const s = net.createServer((c) => { links[name] = c; let buf = ''; c.on('data', (d) => { buf += d; let i;
            while ((i = buf.indexOf('\n')) >= 0) { sent[name].push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } }); c.on('error', () => {}); });
        s.listen(path.join(dir, name)); return s;
    });
    const say = async (name, msg) => { links[name].write(JSON.stringify(msg) + '\n'); await wait(40); };
    const quiet = { info() {}, warn() {} };
    const control = new WazeClusterControl({ log: quiet, renderPath: path.join(dir, 'ctl'), patchPath: path.join(dir, 'patch'),
        pendingPath: path.join(dir, 'none'), aaPendingPath: path.join(dir, 'none2'), retryMs: 50 });
    const logs = new LogsControl({ log: quiet, path: path.join(dir, 'logs'), retryMs: 50 });
    const profiles = new ProfileSync({ control, log: quiet, readProfile: read });   // not started: no driver profile here
    let now = 1000;
    const screen = createScreen({ control, logs, profiles, now: () => now });
    let targets = {}, shot;
    const draw = () => { const cv = new record.Recorder(1600, 520); cv.own = true; targets = {};
        cv.target = (x, y, w, h, run, key) => { targets[key] = { run, x, y, w, h }; return cv; }; screen.draw(cv); shot = cv;
        Object.keys(targets).forEach((k) => { const t = targets[k]; assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= 1600 && t.y + t.h <= 540, 'off screen ' + k); }); return cv; };
    const tap = async (key) => { draw(); assert.ok(targets[key], 'no target ' + key + ' (have ' + Object.keys(targets).join(' ') + ')'); targets[key].run(); await wait(40); };
    const greyed = (keys) => { draw(); keys.forEach((k) => assert.ok(!targets[k], k + ' must take no tap')); };
    const out = process.argv[2];
    const png = (name) => {
        if (!out) return;
        draw(); const img = new Canvas(shot.w, shot.h); record.play(shot.words(), img);
        const w = shot.w, h = shot.h, raw = Buffer.alloc((w * 4 + 1) * h);
        for (let y = 0; y < h; y++) Buffer.from(img.d.buffer, img.d.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
        const crc = (b) => { let n = 0xffffffff; for (const x of b) { let c = (n ^ x) & 255; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return (n ^ 0xffffffff) >>> 0; };
        const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const b = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
        const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
        fs.writeFileSync(path.join(out, name + '.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
    };

    const PAGES = ['map', 'hud', 'carplay', 'aa', 'logs'];
    const ACTS = /^(show_|guide|own|size_|keep|move_|cp_|aa_|zoom_|card|capture|logs_save|restart)/;
    for (const p of PAGES) { screen.go(p); draw(); assert.deepStrictEqual(Object.keys(targets).filter((k) => ACTS.test(k)), [], p + ': nothing can act with the screen closed'); }
    screen.go('map');
    screen.setOpen(true); await wait(150);
    assert.ok(control.connectedRender() && control.connectedPatch());
    assert.ok(!links.logs, 'the logs socket only on the Logs page');
    console.log('ok   closed or not connected: everything greyed');

    await say('patch', { ev: 'status', state: 'patched', own_settings: false, carplay: 'ok', removable: true });
    await say('ctl', { ev: 'status', cluster: 1, hud: 0, hud_state: 'off', hud_width_pct: 0, hud_x: 0, hud_y: 0, hud_keep_shown: 0, hide_bmw_guidance: 0 });
    greyed(['size_plus', 'move_up', 'keep']);
    png('map-map');
    await tap('show_both');
    assert.deepStrictEqual(sent.ctl.filter((m) => m.cmd === 'hud' || m.cmd === 'cluster'), [{ cmd: 'hud', on: '1' }], 'show on both: the HUD switched on');
    assert.ok(sent.patch.some((m) => m.cmd === 'hud' && m.on === 1), 'and saved by the patch tool');
    await tap('guide');
    assert.ok(sent.ctl.some((m) => m.cmd === 'guide' && m.hide === 1));
    console.log('ok   map page: where it shows, and BMW\'s turn box');

    await say('patch', { ev: 'hud-reply', ok: true, own_settings: false });
    await say('ctl', { ev: 'status', cluster: 1, hud: 1, hud_state: 'showing', hud_width_pct: 0, hud_x: 0, hud_y: 0, hud_keep_shown: 0, hide_bmw_guidance: 1 });
    screen.go('hud'); png('map-hud');
    const had = sent.ctl.length;
    await tap('size_plus'); await tap('move_right'); await tap('move_down'); await tap('keep');
    const cmds = sent.ctl.slice(had);
    assert.ok(cmds.some((m) => m.hud_width_pct), 'size');
    assert.ok(cmds.some((m) => +m.hud_x > 0) && cmds.some((m) => +m.hud_y > 0), 'moved right and down');
    assert.ok(cmds.some((m) => m.hud_keep_shown === '1'), 'keep over pop-ups');
    console.log('ok   HUD page: size, moves, keep over BMW\'s pop-ups');

    screen.go('carplay'); png('map-carplay');
    greyed(['cp_patch']);                                     // already patched: only removing is offered
    await tap('cp_remove');
    assert.ok(!sent.patch.some((m) => m.cmd === 'revert'), 'one tap does nothing to the head unit');
    now += CONFIRM_MS + 1; await tap('cp_remove');
    assert.ok(!sent.patch.some((m) => m.cmd === 'revert'), 'a late second tap asks again');
    screen.go('map'); screen.go('carplay'); await tap('cp_remove');
    assert.ok(!sent.patch.some((m) => m.cmd === 'revert'), 'leaving the page forgets the first tap');
    await tap('cp_remove');
    assert.strictEqual(sent.patch.filter((m) => m.cmd === 'revert').length, 1, 'two taps');
    await say('patch', { ev: 'status', state: 'original', own_settings: false, carplay: 'deferred', pending: 'revert', removable: false });
    greyed(['cp_patch', 'cp_remove']);
    await tap('restart');
    assert.ok(!sent.patch.some((m) => m.cmd === 'reboot'), 'restart needs two taps too');
    await tap('restart');
    assert.strictEqual(sent.patch.filter((m) => m.cmd === 'reboot').length, 1);
    console.log('ok   CarPlay page and restart: two taps for anything that changes the head unit');

    greyed(['capture']);                                       // nothing more while the restart is under way
    await say('patch', { ev: 'reboot-reply', ok: false });
    screen.go('aa'); png('map-aa'); draw();
    screen.go('logs'); await wait(150);
    assert.ok(links.logs, 'the logs socket opens with the page');
    await say('logs', { ev: 'state', saving: false, url: 'http://192.168.0.1:8080/logs', archives: [{ name: 'logs-1.tar.gz', size: 2097152 }] });
    await say('patch', { ev: 'capture', capture: { state: 'off' } });
    png('map-logs');
    await tap('logs_save'); assert.ok(sent.logs.some((m) => m.cmd === 'save'));
    const before = sent.patch.length; await tap('capture');
    assert.ok(sent.patch.slice(before).some((m) => m.cmd === 'capture-start'));
    const cv = draw(); assert.ok(cv.words().length > 1000, 'the QR code is drawn');
    screen.setOpen(false); await wait(50);
    assert.ok(!control.connectedRender() && !control.connectedPatch() && !logs.socket.connected(), 'screen closed: sockets closed');
    console.log('ok   logs page, and the sockets are let go when the screen closes');
    profiles.stop(); servers.forEach((s) => s.close()); fs.rmSync(dir, { recursive: true, force: true });
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
