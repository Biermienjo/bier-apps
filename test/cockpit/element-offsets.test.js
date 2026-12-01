'use strict';
// Moving Bier Cockpit's readouts. Run from the repo root: node test/cockpit/element-offsets.test.js
const assert = require('assert');
const M = require('../../projects/cockpit-plus/apps/id7_cockpit_plus/element_offsets');
const base = { target: 'hud', x: 136, y: 100, w: 260, h: 100, z: 12 };
assert.strictEqual(M.apply(undefined, 'hud_main', base), base);
let o = M.change({}, 'hud_main', 'right'); o = M.change(o, 'hud_main', 'down');
assert.deepStrictEqual(M.apply(o, 'hud_main', base), Object.assign({}, base, { x: 146, y: 110 }));
assert.strictEqual(M.apply(o, 'hud_nav', base), base, 'one readout at a time');
let far = o; for (let i = 0; i < 400; i++) far = M.change(far, 'hud_main', 'left');
assert.strictEqual(M.apply(far, 'hud_main', base).x, 0);
assert.deepStrictEqual(M.change(o, 'hud_main', 'reset'), {});
assert.strictEqual(M.apply({ speed: { dx: 50, dy: 0 }, right_widget: { dx: 50, dy: 0 } }, 'speed', base), base, 'speed and right widget stay');
assert.ok(M.status(o, 0)[1].indexOf('X +10 px, Y +10 px') >= 0);
console.log('ok   readouts move one by one, 10 px a press, held on their screen, resettable');
