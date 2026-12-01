'use strict';
// Waze's speed-limit sign and turn card as this car's iPhone draws them, from small crops of frames taken on the car
// (1 Dec 2026; no street names, only the sign and the distance row). Each crop is put back at its place in an empty
// 1920 x 720 frame and read. From the repo root: node test/waze-eta-reader/crops.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { model, readSpeedLimit, readTurn } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');
const templates = model([require('../../projects/sound-drive/tools/waze-eta-reader/eta-atlas.json')]);
const dir = path.join(__dirname, 'crops'), place = JSON.parse(fs.readFileSync(path.join(dir, 'crops.json'), 'utf8'));

function frame(names) {
    const f = Buffer.alloc(1920 * 720 * 4);
    for (let i = 0; i < f.length; i += 4) { f[i] = 61; f[i + 1] = 45; f[i + 2] = 37; f[i + 3] = 255; }
    names.forEach((n) => {
        const [x, y, w, h] = place[n], px = zlib.gunzipSync(fs.readFileSync(path.join(dir, n + '.rgba.gz')));
        for (let r = 0; r < h; r++) px.copy(f, ((y + r) * 1920 + x) * 4, r * w * 4, (r + 1) * w * 4);
    });
    return f;
}
const limit = (names, layout) => readSpeedLimit(frame(names), 1920, 720, templates, layout);
const turn = (names, layout) => readTurn(frame(names), 1920, 720, templates, layout);

// the limit: 90 was never read (the atlas' 9 did not fit Waze's narrow digits); the sign sits lower with Waze's top buttons
assert.strictEqual(limit(['full-sign-90'], 'fullscreen'), 90);
assert.strictEqual(limit(['full-sign-120'], 'fullscreen'), 120);
assert.strictEqual(limit(['full-sign-30-low'], 'fullscreen'), 30);
assert.strictEqual(limit(['split-sign-90'], 'dashboard'), 90);
assert.strictEqual(limit([], 'fullscreen'), null, 'no sign, no limit');
console.log('ok   the limit: 30, 90 and 120, in both layouts and a lower sign');

// the turn card: the first digit used to be cut (290 m read as 390 m), and straight on was unknown
assert.deepStrictEqual(turn(['full-card-290'], 'fullscreen'), { kind: 'fork-right', distance: '290 m' });
assert.deepStrictEqual(turn(['full-card-fork-930'], 'fullscreen'), { kind: 'fork-right', distance: '930 m' });
assert.deepStrictEqual(turn(['full-card-straight-28'], 'fullscreen'), { kind: 'straight', distance: '2.8 km' });
assert.deepStrictEqual(turn(['split-card-straight-31'], 'dashboard'), { kind: 'straight', distance: '3.1 km' });
const other = turn(['full-card-other-570'], 'fullscreen');
assert.strictEqual(other.distance, '570 m');
assert.ok(other.kind === 'other' || other.kind === 'straight', other.kind);
assert.strictEqual(turn([], 'fullscreen'), null, 'no card, no turn');
console.log('ok   the turn card: the whole distance, straight on, and an unknown icon still gives the distance');
