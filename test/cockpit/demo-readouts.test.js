'use strict';
// Example values for the readouts, only standing still. From the repo root: node test/cockpit/demo-readouts.test.js
const assert = require('assert');
const { DemoReadouts, MAX_MS } = require('../../projects/cockpit-plus/apps/id7_cockpit_plus/demo_readouts');

const live = (more) => Object.assign({ speedKmh: 0, stage: 'P', soc: 55, cabinTempC: null, leadVehicle: null,
    navRouteActive: false, hudNav: { routeActive: false, show: null, wocHudShowing: true, miniMapActive: false, summary: 'none' } }, more);
const d = new DemoReadouts();
const t0 = live();
assert.strictEqual(d.apply(t0, 1000), t0, 'off: the car data as it is');

assert.strictEqual(d.toggle(live(), 1000), true);
const t = d.apply(live(), 2000);
assert.ok(t.leadVehicle.active && t.leadVehicle.gapM > 0, 'a car ahead');
assert.ok(t.hudNav.routeActive && t.hudNav.show.road && t.hudNav.eta.text, 'a turn, a road name and an arrival time');
assert.ok(t.hudNav.turnDistMeters < 350, 'near enough for the turn card');
assert.strictEqual(t.hudNav.wocHudShowing, true, 'the real Waze HUD map stays as it is');
assert.strictEqual(t.speedKmh, 0);
assert.strictEqual(t.soc, 55, 'real values stay');
assert.ok(typeof t.cabinTempC === 'number', 'a missing one is filled in');
console.log('ok   example values fill what is not there, the rest stays real');

const moving = live({ speedKmh: 12, stage: 'D' });
assert.strictEqual(d.apply(moving, 3000), moving, 'driving: no examples');
assert.strictEqual(d.on(3000), false, 'and it stays off after');
assert.strictEqual(d.toggle(moving, 4000), false, 'cannot be switched on while driving');
assert.strictEqual(d.toggle(live({ speedKmh: null, stage: null }), 4000), true);
assert.strictEqual(d.on(4000 + MAX_MS + 1), false, 'ends by itself');
d.toggle(live(), 4001);                                // switch the still running one off
d.toggle(live(), 5000);
assert.strictEqual(d.toggle(live(), 6000), false, 'second press: off');
assert.deepStrictEqual(d.settings({ hudNavMode: 'yield_route', x: 1 }), { hudNavMode: 'yield_route', x: 1 }, 'off: settings as they are');
d.toggle(live(), 7000);
assert.strictEqual(d.settings({ hudNavMode: 'yield_route' }).hudNavMode, 'own_nav_minimap', 'the example route must not hide the HUD');
assert.strictEqual(d.settings({ hudNavMode: 'keep' }).hudNavMode, 'keep');
console.log('ok   only standing still, off after two minutes or a second press');
