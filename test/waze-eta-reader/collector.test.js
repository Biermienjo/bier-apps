'use strict';
// The frame collector and its lease in the reader. Run from the repo root: node test/waze-eta-reader/collector.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const TOOL = '../../projects/sound-drive/tools/waze-eta-reader';
const { createCollector, EVERY_MS, GRACE_MS } = require(TOOL + '/collector');
const { state, LEASE } = require(TOOL + '/reader');

const ok = (name) => console.log('ok   ' + name);
const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'frames-')), 'frames');

(async () => {
    let now = Date.parse('2026-12-01T10:00:00Z'), kb = 10 * 1024 * 1024;
    const c = createCollector({ dir, now: () => now, free: (d, done) => done(kb), maxFiles: 3 });
    const frame = Buffer.alloc(64000, 7);
    const offer = (eta) => new Promise((r) => c.offer(frame, eta, r));

    assert.strictEqual(await offer(false), false);
    assert.ok(!fs.existsSync(dir));
    ok('nothing before Waze has been seen');
    assert.strictEqual(await offer(true), true);
    const first = fs.readdirSync(dir);
    assert.strictEqual(first.length, 1);
    assert.ok(zlib.gunzipSync(fs.readFileSync(path.join(dir, first[0]))).equals(frame));
    ok('a frame with the arrival time is kept as it is, packed');
    now += EVERY_MS - 1; assert.strictEqual(await offer(true), false);
    now += 1; assert.strictEqual(await offer(true), true);
    ok('at most one every 10 s');
    now += GRACE_MS; assert.strictEqual(await offer(false), true);
    now += EVERY_MS; assert.strictEqual(await offer(false), false);
    ok('without the arrival time only for 20 s more');
    for (let i = 0; i < 4; i++) { now += EVERY_MS; assert.strictEqual(await offer(true), true); }
    assert.strictEqual(fs.readdirSync(dir).length, 3);
    assert.ok(!fs.readdirSync(dir).includes(first[0]));
    assert.strictEqual(c.status().count, 3);
    ok('only the newest are kept');
    kb = 1000; now += EVERY_MS;
    assert.strictEqual(await offer(true), false);
    assert.strictEqual(c.status().note, 'disk nearly full');
    ok('nothing written when the disk is nearly full');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    c.clear();
    assert.deepStrictEqual(fs.readdirSync(dir), ['notes.txt']);
    ok('delete removes the frames only');

    let t = 1000;
    const probe = state(() => t);
    assert.strictEqual(probe.captureToken(), null);
    probe.start('collect'); probe.setFront(true);
    assert.ok(probe.captureToken() !== null && probe.wantsCollect() && !probe.wantsManeuvers() && !probe.wantsLimit());
    probe.start('navigation'); probe.stop();
    assert.ok(probe.captureToken() !== null && probe.wantsCollect());
    probe.setFront(false); assert.strictEqual(probe.captureToken(), null);
    probe.setFront(true); t += LEASE + 1; assert.strictEqual(probe.captureToken(), null);
    probe.start('collect'); probe.stopCollect(); assert.strictEqual(probe.captureToken(), null);
    ok('reader: captures for the collector only while asked and CarPlay is on screen');
})().catch((e) => { console.error(e); process.exit(1); });
