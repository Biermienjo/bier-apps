'use strict';
// Reads the frames captured on the car (1920 x 720 RGBA, gzipped) with ocr.js and checks the results.
// Run from the repo root: node test/waze-eta-reader/frames.test.js
// A new frame: on the car, with Waze guiding on the CarPlay screen, run
//   WAYLAND_DISPLAY=wayland-0 XDG_RUNTIME_DIR=/run/wayland /usr/bin/winston-grabber -s center -n 1 /tmp/f.rgb && gzip -c /tmp/f.rgb > /tmp/f.rgb.gz
// download /tmp/f.rgb.gz with Phone Terminal, put it in test/waze-eta-reader/frames and add its expected reading below.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');
const { model, readEta, readTurn, readSpeedLimit, hasWazeDock } = require('../../projects/sound-drive/tools/waze-eta-reader/ocr');

const CASES = [
    { file: 'split-roundabout.rgb.gz', layout: 'dashboard',
      eta: { arrival: '01:19', duration: '7 min', distance: '5 km' }, turn: { kind: 'roundabout', distance: '600 m', exit: 1 }, limit: 30 },
    { file: 'full-left.rgb.gz', layout: 'fullscreen',
      eta: { arrival: '01:33', duration: '7 min', distance: '4,3 km' }, turn: { kind: 'left', distance: '30 m' }, limit: 30 },
];

const templates = model([require('../../projects/sound-drive/tools/waze-eta-reader/eta-atlas.json')]);
let failed = 0;
for (const c of CASES) {
    const frame = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'frames', c.file)));
    const eta = readEta(frame, 1920, 720, templates);
    const turn = eta ? readTurn(frame, 1920, 720, templates, eta.layout) : null;
    try {
        assert.ok(eta, 'no ETA read');
        assert.strictEqual(eta.layout, c.layout);
        assert.deepStrictEqual({ arrival: eta.arrival, duration: eta.duration, distance: eta.distance }, c.eta);
        assert.deepStrictEqual(turn, c.turn);
        assert.ok(hasWazeDock(frame, 1920, 720), 'Waze icon in the CarPlay dock (the limit is only read when it is there)');
        // the other dock icons are not Waze: with Waze's square painted over, it is not found
        const other = Buffer.from(frame);
        for (let y = 200; y < 300; y++) for (let x = 30; x < 130; x++) other.fill(0, (y * 1920 + x) * 4, (y * 1920 + x) * 4 + 3);
        assert.ok(!hasWazeDock(other, 1920, 720), 'no Waze icon, no dock');
        // no sign, no limit: the dial with the driven speed beside it is not read as one
        const bare = Buffer.from(frame), at = eta.layout === 'fullscreen' ? [1778, 78] : [1043, 89];
        for (let y = -34; y <= 34; y++) for (let x = -34; x <= 34; x++) if (x * x + y * y <= 34 * 34) {
            const i = ((at[1] + y) * 1920 + at[0] + x) * 4; bare[i] = 61; bare[i + 1] = 45; bare[i + 2] = 37;
        }
        assert.strictEqual(readSpeedLimit(bare, 1920, 720, templates, eta.layout), null, 'no sign, no limit');
        assert.strictEqual(readSpeedLimit(frame, 1920, 720, templates, eta.layout), c.limit, 'speed limit');
        console.log('ok   ' + c.file);
    } catch (e) {
        failed++;
        console.log('FAIL ' + c.file + ': ' + e.message + '\n     eta ' + JSON.stringify(eta) + '\n     turn ' + JSON.stringify(turn));
    }
}
process.exit(failed ? 1 : 0);
