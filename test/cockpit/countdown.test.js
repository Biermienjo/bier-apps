'use strict';
// Bier Cluster 0.16.3: the turn's distance counted down with the car's speed between Waze readings.
// From the repo root: node test/cockpit/countdown.test.js
const assert = require('assert');
const path = require('path');
const { parseMeters, formatMeters, Odometer, Countdown } = require(path.join(__dirname, '../../projects/cockpit-plus/apps/id7_cockpit_plus/countdown'));

assert.strictEqual(parseMeters('160 m'), 160);
assert.strictEqual(parseMeters('1,2 km'), 1200);
assert.strictEqual(parseMeters('0 m'), 0);
assert.strictEqual(parseMeters('0.4 mi'), null);
assert.strictEqual(formatMeters(163), '160 m');
assert.strictEqual(formatMeters(1249), '1,2 km');
assert.strictEqual(formatMeters(996), '1,0 km');
assert.strictEqual(formatMeters(4), '0 m');
console.log('ok   distances read and written as Waze does');

// 50 km/h = 13.9 m/s; the reading "300 m" is from a picture taken 2 s before it arrives
let t = 0;
const odo = new Odometer(), c = new Countdown();
const drive = (ms) => { for (let i = 0; i < ms / 40; i++) { t += 40; odo.add(t, 50); } };
odo.add(t, 50);
drive(3000);
const seen = t - 2000;
c.feed('left|', '300 m', seen, odo);
assert.strictEqual(c.value(odo), '270 m', 'the 2 s since the picture are taken off at once: ' + c.value(odo));
drive(5000);
assert.strictEqual(c.value(odo), '200 m', 'and it counts down while no new reading comes: ' + c.value(odo));
// a new reading within Waze's rounding of the count: no jump
c.feed('left|', '210 m', t - 1000, odo);
assert.strictEqual(c.value(odo), '200 m', 'a reading within the rounding does not make it jump');
// a reading well off: it corrects
c.feed('left|', '150 m', t, odo);
assert.strictEqual(c.value(odo), '150 m', 'a reading well off corrects it');
drive(20000);
assert.strictEqual(c.value(odo), '0 m', 'never below 0');
// a new turn starts afresh
c.feed('right|', '1,4 km', t, odo);
assert.strictEqual(c.value(odo), '1,4 km');
c.feed('roundabout|2', '0.3 mi', t, odo);
assert.strictEqual(c.value(odo), '0.3 mi', 'miles: shown as read');
// standing still: nothing changes
const o2 = new Odometer(), c2 = new Countdown();
let t2 = 0;
o2.add(t2, 0); c2.feed('left|', '80 m', t2, o2);
for (let i = 0; i < 100; i++) { t2 += 40; o2.add(t2, 0); }
assert.strictEqual(c2.value(o2), '80 m');
console.log('ok   countdown: reading age taken off, counts with the speed, rounding kept, corrects, new turns afresh');
