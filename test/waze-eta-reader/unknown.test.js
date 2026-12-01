'use strict';
// What the reader keeps of what it cannot read: small crops, not frames, rate limited, capped.
// From the repo root: node test/waze-eta-reader/unknown.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { model, unreadable, readSpeedLimit, readAlert } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');
const { createUnknowns } = require('../../projects/sound-drive/tools/waze-eta-reader/unknown');
const templates = model([require('../../projects/sound-drive/tools/waze-eta-reader/eta-atlas.json')]);
const crops = path.join(__dirname, 'crops'), place = JSON.parse(fs.readFileSync(path.join(crops, 'crops.json'), 'utf8'));
function frame(names) {
    const f = Buffer.alloc(1920 * 720 * 4);
    for (let i = 0; i < f.length; i += 4) { f[i] = 61; f[i + 1] = 45; f[i + 2] = 37; f[i + 3] = 255; }
    names.forEach((n) => {
        const [x, y, w, h] = place[n], px = zlib.gunzipSync(fs.readFileSync(path.join(crops, n + '.rgba.gz')));
        for (let r = 0; r < h; r++) px.copy(f, ((y + r) * 1920 + x) * 4, r * w * 4, (r + 1) * w * 4);
    });
    return f;
}

// a sign that is there but not read, an alert card without its distance, an icon only called 'other'
const sign = unreadable(frame(['full-sign-90']), 1920, 720, 'fullscreen', { wantsLimit: true, limit: null });
assert.strictEqual(sign.length, 1);
assert.ok(sign[0].kind === 'sign' && sign[0].w > 60 && sign[0].w < 160 && sign[0].x > 1650, JSON.stringify(sign));
assert.deepStrictEqual(unreadable(frame(['full-sign-90']), 1920, 720, 'fullscreen', { wantsLimit: true, limit: 90 }), [], 'read: nothing kept');
assert.deepStrictEqual(unreadable(frame([]), 1920, 720, 'fullscreen', { wantsLimit: true, limit: null }), [], 'no sign: nothing kept');
const card = unreadable(frame(['full-alert-camera-100']), 1920, 720, 'fullscreen', { wantsAlert: true, alert: null });
assert.ok(card.length === 1 && card[0].kind === 'alert' && card[0].w > 400, JSON.stringify(card));
assert.deepStrictEqual(unreadable(frame(['full-alert-camera-100']), 1920, 720, 'fullscreen', { wantsAlert: true, alert: { kind: 'camera' } }), []);
const icon = unreadable(frame(['full-card-other-570']), 1920, 720, 'fullscreen', { turn: { kind: 'other', distance: '570 m' } });
assert.ok(icon.length === 1 && icon[0].kind === 'icon' && icon[0].w > 150, JSON.stringify(icon));
assert.deepStrictEqual(unreadable(frame([]), 1920, 720, 'fullscreen', { turn: { kind: 'left' } }), []);
console.log('ok   what could not be read is found: a sign, an alert card, an unknown arrow');

(async () => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'unk-')), 'unknown');
    let time = 1000;
    const keep = createUnknowns({ dir, now: () => time, free: (d, cb) => cb(9e9), maxFiles: 3 });
    const wait = (rects, f) => new Promise((r) => keep.offer(f, 1920, rects, r));
    const f = frame(['full-sign-90', 'full-alert-camera-100']);
    assert.strictEqual(await wait(sign, f), true);
    const name = fs.readdirSync(dir)[0];
    assert.ok(/^unknown-sign-19700101-000001-\d+x\d+\.rgba\.gz$/.test(name), name);
    const [w, h] = name.match(/-(\d+)x(\d+)\./).slice(1).map(Number);
    assert.strictEqual(zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).length, w * h * 4, 'the crop, not the frame');
    assert.ok(fs.statSync(path.join(dir, name)).size < 200000);
    assert.strictEqual(await wait(sign, f), false, 'one of a kind every 30 s');
    time += 31000;
    assert.strictEqual(await wait(sign.concat(card), f), true);
    assert.strictEqual(keep.status().count, 3);
    time += 31000; assert.strictEqual(await wait(sign.concat(card), f), true);
    assert.strictEqual(keep.status().count, 3, 'the oldest go: never more than the cap');
    keep.clear();
    assert.strictEqual(keep.status().count, 0);
    assert.strictEqual(await wait([], f), false);
    const none = createUnknowns({ dir, now: () => time, free: (d, cb) => cb(100) });
    assert.strictEqual(await new Promise((r) => none.offer(f, 1920, sign, r)), false, 'a nearly full disk: nothing written');
    console.log('ok   the crops: small, one of a kind per 30 s, capped, deletable, not on a full disk');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
