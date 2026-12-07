'use strict';
// Waze's speed-limit sign and turn card as this car's iPhone draws them, from small crops of frames taken on the car
// (1 Dec 2026; no street names, only the sign and the distance row). Each crop is put back at its place in an empty
// 1920 x 720 frame and read. From the repo root: node test/waze-eta-reader/crops.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { model, readSpeedLimit, readTurn, readEta } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');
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

// 0.6.1: an hour and more ("1:24 hr · 127 km", Nathan's screen, 5 Dec 2026) was never read: no arrival
const eta = readEta(frame(['full-eta-hours']), 1920, 720, templates);
assert.deepStrictEqual(eta && [eta.arrival, eta.duration, eta.distance, eta.layout], ['17:56', '1:24 hr', '127 km', 'fullscreen']);
console.log('ok   arrival with a duration of an hour and more');
// 0.7.0: lanes (the lane to take marked) and the "then" arrow (Nathan's screens, 6 Dec 2026; road names painted out)
const lanesOf = (t) => t.lanes.map((l) => l.kind[0] + (l.active ? '*' : '')).join(' ');
for (const [name, lanes, then] of [['full-lanes-then-right', 'l s s r*', 'right'], ['full-lanes-then-left', 'l s* s*', 'left'], ['full-lanes-no-then', 'l s* r', undefined]]) {
    const t = readTurn(frame([name]), 1920, 720, templates, 'fullscreen');
    assert.ok(t && t.lanes, name + ': lanes read ' + JSON.stringify(t));
    assert.strictEqual(lanesOf(t), lanes, name);
    assert.strictEqual(t.then, then, name + ': then');
}
console.log('ok   lanes and the then arrow');
// 0.7.1: the split-screen card (frames of 1 Dec 2026; road names painted out)
for (const [name, lanes, then] of [['split-then-right', null, 'right'], ['split-lanes-straight', 'l s* r', undefined],
    ['split-lanes-right', 's s s r* r', undefined], ['split-lanes-two', 's s r* r*', undefined]]) {
    const t = readTurn(frame([name]), 1920, 720, templates, 'dashboard');
    assert.ok(t, name + ': read');
    assert.strictEqual(t.lanes ? lanesOf(t) : null, lanes, name);
    assert.strictEqual(t.then, then, name + ': then');
}
console.log('ok   split screen: lanes and the then arrow');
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

// 0.5.2: what the first drive's frames still missed
const { readAlert } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');
const alert = (names) => readAlert(frame(names), 1920, 720, templates);
assert.deepStrictEqual(alert(['full-alert-camera-100']), { kind: 'camera', distance: '100 m' });
assert.deepStrictEqual(alert(['full-alert-camera-490']), { kind: 'camera', distance: '490 m' }, 'a title on two lines');
assert.deepStrictEqual(alert(['full-alert-confirm-360']), { kind: 'alert', distance: '360 m' }, 'Still there / Not there: another icon');
assert.strictEqual(alert(['full-card-290']), null, 'a turn card is no alert');
assert.strictEqual(alert([]), null);
console.log('ok   Waze alerts: a speed camera and another alert, with their distance');

// the card lower down while Waze shows its top buttons, and the sign with it
assert.strictEqual(turn(['full-card-shifted-roundabout'], 'fullscreen').kind, 'roundabout');
assert.strictEqual(turn(['full-card-shifted-roundabout'], 'fullscreen').distance, '600 m');
assert.strictEqual(limit(['full-sign-30-shifted'], 'fullscreen'), 30);
console.log('ok   the card and the sign lower down, with the top buttons shown');

// a split-screen card that centres its first row (lane row, "Go straight on")
assert.deepStrictEqual(turn(['split-card-centred-11'], 'dashboard'), { kind: 'straight', distance: '1.1 km' });
assert.strictEqual(limit(['split-sign-centred'], 'dashboard'), 120);
console.log('ok   a split-screen card with its first row centred');

// 0.8.0: Waze's day style (Nathan's screens, 7 Dec 2026; no street names), and one arrow that goes straight on and off
{
    const { hasWazeDock } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');
    const marks = (t) => t.lanes.map((l) => l.kind + (l.active ? '*' : '') + (l.branch ? '+' : '')).join(' ');
    const arrival = (name) => { const e = readEta(frame([name]), 1920, 720, templates); return e && [e.arrival, e.duration, e.distance, e.layout]; };
    assert.deepStrictEqual(arrival('day-full-eta'), ['12:47', '30 min', '54 km', 'fullscreen']);
    assert.deepStrictEqual(arrival('day-split-eta'), ['12:48', '47 min', '84 km', 'dashboard']);
    assert.ok(hasWazeDock(frame(['day-dock']), 1920, 720), 'the Waze tile in a light dock');
    assert.ok(!hasWazeDock(frame([]), 1920, 720));
    console.log('ok   day style: arrival in both layouts and the dock');
    for (const [name, layout, distance, lanes] of [
        ['day-full-lanes-straight-right', 'fullscreen', '270 m', 'straight straight-right right* right*'],
        ['day-full-lanes-lit-straight', 'fullscreen', '800 m', 'straight* straight* straight-right* right'],
        ['night-full-lanes-straight-right', 'fullscreen', '480 m', 'straight* straight-right* right'],
        ['day-split-card-lanes', 'dashboard', '1 km', 'straight straight right* right*'],
        ['day-split-card-lanes-one-off', 'dashboard', '790 m', 'straight* straight* straight* right'],
    ]) {
        const t = turn([name], layout);
        assert.ok(t && t.lanes, name + ': ' + JSON.stringify(t));
        assert.deepStrictEqual([t.distance, marks(t)], [distance, lanes], name);
    }
    console.log('ok   day style turn cards, and straight + right in one lane');
}
