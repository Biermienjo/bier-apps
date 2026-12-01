'use strict';
// Bier Cockpit's screen: how a press steps a setting, and that every old menu row has a page. From the repo root:
// node test/cockpit/screen.test.js
const assert = require('assert');
const Module = require('module');
const path = require('path');
const resolve = Module._resolveFilename;
const KIT = path.join(__dirname, '../../projects/cockpit-plus/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime');
Module._resolveFilename = function (req, ...rest) {
    if (req.indexOf('./kit/') === 0) req = path.join(KIT, req.slice(6));
    return resolve.call(this, req, ...rest);
};
const APP = '../../projects/cockpit-plus/apps/id7_cockpit_plus';
const { step, valueText, PADS, PARENT, RAIL } = require(APP + '/bier_shell');
const MENU = require(APP + '/bier_menu');
const spec = require(APP + '/app.json');

const choice = { type: 'choice', options: [['a', 'A'], ['b', 'B'], ['c', 'C']] };
assert.strictEqual(step(choice, 'a', 1), 'b');
assert.strictEqual(step(choice, 'a', -1), 'c', 'a choice goes round');
const number = { type: 'number', unit: 'px', steps: [28, 36, 44] };
assert.strictEqual(step(number, 36, 1), 44);
assert.strictEqual(step(number, 44, 1), 44, 'a number stops at its end');
assert.strictEqual(step(number, 40, 1), 44);
assert.strictEqual(step(number, 40, -1), 36);
assert.strictEqual(valueText(number, 36), '36 px');
console.log('ok   settings step through their values');

const keys = spec.settings.map((s) => s.key);
Object.keys(MENU).forEach((p) => MENU[p].rows.forEach((r) => { if (r.setting) assert.ok(keys.indexOf(r.setting) >= 0, p + ' ' + r.setting); }));
Object.keys(PADS).forEach((p) => {
    const ids = MENU[p].rows.filter((r) => r.button).map((r) => r.button);
    const used = PADS[p].pad.concat(PADS[p].side.map((b) => b[0]));
    used.forEach((id) => assert.ok(ids.indexOf(id) >= 0 || /^(BOX|DATA|BTN_POS)_/.test(id), p + ' ' + id));
    ids.filter((id) => !/NAV_TO/.test(id)).forEach((id) => assert.ok(used.indexOf(id) >= 0, p + ' has no button for ' + id));
});
Object.keys(PARENT).forEach((p) => assert.ok(MENU[p] && RAIL.some((r) => r[0] === PARENT[p]), p));
console.log('ok   every old menu row has its place on the new screen');

// The screen is recorded for the car's renderer, which reads a font's baked glyphs. Cockpit swaps the kit's fonts
// for vector ones at start (empty glyph list, drawn per letter), so the recorder must keep its own.
const fonts = require(path.join(KIT, 'fonts'));
const record = require(path.join(KIT, 'record'));
const bmwFont = require(APP + '/bmw_font');
bmwFont.installStockBmwFonts(fonts, {});
assert.ok(fonts.get('bold', 30, 'A')._vec, 'the swapped fonts are on, as in the car');
['bold', 'label'].forEach((font) => {
    const r = new record.Recorder(400, 100);
    const width = r.text('Overview 12', 10, 60, 30, [255, 255, 255, 255], { font, literal: true });
    assert.ok(r.words().length > 0 && r.atlases.size === 1, font + ': the screen records its letters');
    const atlas = record.atlasById([...r.atlases][0]);
    assert.ok(atlas.atlasW > 0 && atlas.alpha && atlas.alpha.length === atlas.atlasW * atlas.atlasH, font + ': with a picture of them');
    assert.ok(width > 100 && Math.abs(r.textWidth('Overview 12', 30, { font, literal: true }) - width) < 1, font + ': measured as drawn');
});
console.log('ok   the screen has text with Cockpit\'s own fonts switched on');
