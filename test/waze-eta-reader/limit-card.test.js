'use strict';
// Bier Route's speed card: Waze's limit with the car's own speed beside it, red above the limit.
// From the repo root: node test/waze-eta-reader/limit-card.test.js
const assert = require('assert');
const Module = require('module');
const path = require('path');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(__dirname, '../../projects/sound-drive/kit/runtime', req.slice(6));
    return resolve.call(this, req, ...rest);
};
const { speedKmh, limitValue, drawLimit, CARD, SCALE } = require('../../projects/sound-drive/apps/waze_eta_ro/limit_card');

// the same signal and factor as Bier Cockpit (app.json config.scaling.speed there)
const cockpit = require('../../projects/cockpit-plus/apps/id7_cockpit_plus/app.json').config.scaling.speed;
assert.strictEqual(speedKmh({ speedVehicleCentreOfGravity: 3200 }), 3200 * cockpit.factor + cockpit.offset);
assert.strictEqual(speedKmh({ speedVehicleCentreOfGravity: { value: '3200' } }), 50);
assert.strictEqual(speedKmh({ speedVehicleCentreOfGravity: cockpit.invalid }), null);
assert.strictEqual(speedKmh({}), null);
console.log('ok   the speed comes out as in Bier Cockpit');

assert.deepStrictEqual(limitValue(50, 49.6), { kmh: 50, speed: 50, over: false }, 'at the limit: not red');
assert.deepStrictEqual(limitValue(50, 50.6), { kmh: 50, speed: 51, over: true }, 'one above: red');
assert.deepStrictEqual(limitValue(30, 0.4), { kmh: 30, speed: 0, over: false });
assert.deepStrictEqual(limitValue(70, null), { kmh: 70, speed: null, over: false }, 'no speed known');
assert.deepStrictEqual(limitValue(null, 57), { kmh: null, speed: 57, over: false }, 'no limit read: the speed, never red');
console.log('ok   red from 1 km/h above the limit as shown');

const part = { w: CARD.w, h: CARD.h };
const count = (px, test, fromX) => {
    let n = 0;
    for (let y = 0; y < part.h * SCALE; y++) for (let x = fromX * SCALE; x < part.w * SCALE; x++) {
        const i = (y * part.w * SCALE + x) * 4;
        if (px[i + 3] > 200 && test(px[i], px[i + 1], px[i + 2])) n++;
    }
    return n;
};
const red = (r, g, b) => r > 190 && g < 90 && b < 90, white = (r, g, b) => r > 220 && g > 220 && b > 220;
const beside = CARD.sign + 6;
const under = drawLimit(part, limitValue(50, 43)), over = drawLimit(part, limitValue(50, 57));
assert.strictEqual(under.length, part.w * part.h * SCALE * SCALE * 4);
assert.ok(count(under, white, beside) > 100 && count(under, red, beside) === 0, 'under: the speed in white');
assert.ok(count(over, red, beside) > 100, 'over: the speed in red');
assert.ok(count(under, red, 0) > 100, 'the sign has its red rim');
console.log('ok   the sign with the speed beside it, red when over');
const none = drawLimit(part, limitValue(null, 57));
assert.ok(count(none, white, beside) > 100 && count(none, red, 0) === 0, 'no limit: the speed in white, no red sign');
console.log('ok   without a limit the speed stays, with an empty sign');
if (process.argv[2]) {   // node ... limit-card.test.js <folder>: pictures of both
    require('fs').writeFileSync(path.join(process.argv[2], 'limit-under.rgba'), under);
    require('fs').writeFileSync(path.join(process.argv[2], 'limit-over.rgba'), over);
}

// 0.7.3: on the cluster the card stands upright: your speed above the limit
{
    const up = { w: speedCardV().w, h: speedCardV().h, vertical: true };
    function speedCardV() { return require('../../projects/sound-drive/apps/waze_eta_ro/limit_card').CARD_V; }
    const rows = (px, test, from, to) => { let n = 0; for (let y = from * SCALE; y < to * SCALE; y++) for (let x = 0; x < up.w * SCALE; x++) { const i = (y * up.w * SCALE + x) * 4; if (px[i + 3] > 200 && test(px[i], px[i + 1], px[i + 2])) n++; } return n; };
    const over = drawLimit(up, limitValue(50, 57)), under = drawLimit(up, limitValue(50, 43)), none = drawLimit(up, limitValue(null, 57));
    assert.strictEqual(over.length, up.w * up.h * SCALE * SCALE * 4);
    assert.ok(rows(over, red, 12, 80) > 100 && rows(over, red, 82, up.h) > 100, 'over: the speed on top in red, the sign\'s rim under it');
    assert.ok(rows(under, white, 12, 62) > 100 && rows(under, red, 0, 80) === 0 && rows(under, red, 82, up.h) > 100, 'under: the speed on top in white');
    assert.ok(rows(none, white, 12, 62) > 100 && rows(none, red, 82, up.h) === 0, 'no limit: the speed, an empty ring');
    assert.ok(up.h > up.w, 'upright');
    console.log('ok   the cluster card stands upright: your speed above the limit');
}

// 0.7.4: the upright card is solid behind the speed: what is under it (BMW's own digits) does not show through
{
    const L = require('../../projects/sound-drive/apps/waze_eta_ro/limit_card');
    const px = L.drawLimit({ w: L.CARD_V.w, h: L.CARD_V.h, vertical: true }, L.limitValue(50, 43));
    const at = (x, y) => px[((y * L.CARD_V.w * L.SCALE) + x) * 4 + 3];
    assert.strictEqual(at(L.CARD_V.w * L.SCALE / 2, 6 * L.SCALE), 255, 'the card\'s upper edge: opaque');
    assert.strictEqual(at(24 * L.SCALE, 60 * L.SCALE), 255, 'beside the digits: opaque');
    assert.strictEqual(at(L.CARD_V.w * L.SCALE / 2, 144 * L.SCALE), 255, 'under the sign: opaque');
    console.log('ok   the cluster card is opaque');
}
