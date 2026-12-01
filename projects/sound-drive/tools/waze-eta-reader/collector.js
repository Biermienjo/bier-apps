'use strict';
/**
 * collector.js - keeps screen frames from a drive, to calibrate what ocr.js cannot read yet (Waze's alerts, the
 * speed-limit sign, lanes). Off unless Bier Route's switch asks for it (the reader's 'collect' lease).
 *
 * Only while Waze guides: a frame is kept while its arrival time reads, and for GRACE_MS after (an alert can cover
 * it), so another CarPlay screen can be in it for at most that long. At most one every EVERY_MS. The newest are
 * kept, within MAX_FILES and MAX_BYTES, and nothing is written with less than MIN_FREE_KB free. The frames stay on
 * the head unit (they show the map, so where the car was); nothing is sent anywhere. Node 8.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');

const DIR = '/var/opt/waze-eta-reader/frames';
const EVERY_MS = 10000, GRACE_MS = 20000;
const MAX_FILES = 150, MAX_BYTES = 100 * 1024 * 1024, MIN_FREE_KB = 500 * 1024;
const NAME = /^frame-[0-9]{8}-[0-9]{6}-[0-9]{3}-(eta|after)\.rgb\.gz$/;

/** Free KB on the file system of dir (df -Pk), or null when it cannot be told. */
function freeKb(dir, done) {
    execFile('/bin/df', ['-Pk', dir], { timeout: 3000 }, (error, out) => {
        const row = String(out || '').trim().split('\n').pop().split(/\s+/);
        done(error || !/^[0-9]+$/.test(row[3] || '') ? null : Number(row[3]));
    });
}

function createCollector(o) {
    const options = o || {};
    const dir = options.dir || DIR, now = options.now || Date.now, free = options.free || freeKb;
    const maxFiles = options.maxFiles || MAX_FILES, maxBytes = options.maxBytes || MAX_BYTES;
    let lastSaved = -Infinity, lastEta = -Infinity, busy = false, note = '';

    function list() {
        let names = [];
        try { names = fs.readdirSync(dir).filter((n) => NAME.test(n)).sort(); } catch (e) { /* nothing yet */ }
        const files = [];
        names.forEach((n) => {
            try { files.push({ name: n, size: fs.statSync(path.join(dir, n)).size }); } catch (e) { /* gone */ }
        });
        return files;
    }
    function trim() {
        const files = list();
        let bytes = files.reduce((sum, f) => sum + f.size, 0);
        while (files.length && (files.length > maxFiles || bytes > maxBytes)) {
            const old = files.shift();
            bytes -= old.size;
            try { fs.unlinkSync(path.join(dir, old.name)); } catch (e) { /* gone */ }
        }
    }
    function stamp(at) {
        const iso = new Date(at).toISOString();     // 2026-12-01T10:11:12.345Z
        return iso.slice(0, 10).replace(/-/g, '') + '-' + iso.slice(11, 19).replace(/:/g, '') + '-' + iso.slice(20, 23);
    }
    return {
        /** A captured frame; eta: its arrival time read. done(saved) for tests. */
        offer(frame, eta, done) {
            const at = now(), end = done || (() => {});
            if (eta) lastEta = at;
            if (busy || at - lastEta > GRACE_MS || at - lastSaved < EVERY_MS) return end(false);
            busy = true;
            const copy = Buffer.from(frame);
            const fail = (why) => { busy = false; note = why; end(false); };
            try { fs.mkdirSync(dir); } catch (e) { if (e.code !== 'EEXIST') return fail('no folder: ' + e.code); }
            free(dir, (kb) => {
                if (kb !== null && kb < MIN_FREE_KB) return fail('disk nearly full');
                zlib.gzip(copy, (error, packed) => {
                    if (error) return fail('pack failed');
                    const file = path.join(dir, 'frame-' + stamp(at) + '-' + (eta ? 'eta' : 'after') + '.rgb.gz');
                    try { fs.writeFileSync(file + '.part', packed); fs.renameSync(file + '.part', file); } catch (e) { return fail('not written: ' + e.code); }
                    lastSaved = at; busy = false; note = '';
                    trim();
                    end(true);
                });
            });
        },
        status() {
            const files = list();
            return { count: files.length, mb: Math.round(files.reduce((s, f) => s + f.size, 0) / 1048576), note };
        },
        clear() {
            list().forEach((f) => { try { fs.unlinkSync(path.join(dir, f.name)); } catch (e) { /* gone */ } });
        },
    };
}

module.exports = { createCollector, freeKb, EVERY_MS, GRACE_MS, DIR };
