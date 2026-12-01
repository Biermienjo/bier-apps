'use strict';
/**
 * unknown.js - small crops of what the reader saw on the CarPlay screen but could not read: a speed-limit sign with
 * a digit it does not know, an alert card without a readable distance, a turn icon it only calls 'other'
 * (0.5.3). They are crops of the sign, the card or the icon, not of the map, at most one of each kind every
 * EVERY_MS and at most MAX_FILES in all (the oldest go). They stay on the head unit; fetched from Phone
 * Terminal they say what to teach the reader next, so nobody has to drive every road. Node 8.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { freeKb } = require('./collector');

const DIR = '/var/opt/waze-eta-reader/unknown';
const EVERY_MS = 30000, MAX_FILES = 60, MIN_FREE_KB = 200 * 1024;
const NAME = /^unknown-(sign|alert|icon)-[0-9]{8}-[0-9]{6}-[0-9]+x[0-9]+\.rgba\.gz$/;

function createUnknowns(o) {
    const options = o || {};
    const dir = options.dir || DIR, now = options.now || Date.now, free = options.free || freeKb;
    const every = options.every === undefined ? EVERY_MS : options.every, maxFiles = options.maxFiles || MAX_FILES;
    const lastAt = {};
    let busy = false;
    const list = () => { try { return fs.readdirSync(dir).filter((n) => NAME.test(n)).sort(); } catch (e) { return []; } };
    function trim() {
        const files = list();
        while (files.length > maxFiles) { try { fs.unlinkSync(path.join(dir, files.shift())); } catch (e) { /* gone */ } }
    }
    const stamp = (at) => { const iso = new Date(at).toISOString(); return iso.slice(0, 10).replace(/-/g, '') + '-' + iso.slice(11, 19).replace(/:/g, ''); };
    return {
        /** rects: [{ kind, x, y, w, h }] of a frame of width x height RGBA; done(saved) for tests. */
        offer(frame, width, rects, done) {
            const end = done || (() => {}), at = now();
            const todo = (rects || []).filter((r) => r.w >= 16 && r.h >= 16 && (lastAt[r.kind] === undefined || at - lastAt[r.kind] >= every));
            if (busy || !todo.length) return end(false);
            busy = true;
            const crops = todo.map((r) => {
                const buf = Buffer.alloc(r.w * r.h * 4);
                for (let y = 0; y < r.h; y++) frame.copy(buf, y * r.w * 4, ((r.y + y) * width + r.x) * 4, ((r.y + y) * width + r.x + r.w) * 4);
                return { r, buf };
            });
            try { fs.mkdirSync(dir); } catch (e) { if (e.code !== 'EEXIST') { busy = false; return end(false); } }
            free(dir, (kb) => {
                if (kb !== null && kb < MIN_FREE_KB) { busy = false; return end(false); }
                let left = crops.length, saved = false;
                const finish = () => { if (--left) return; busy = false; trim(); end(saved); };
                crops.forEach(({ r, buf }) => zlib.gzip(buf, (error, packed) => {
                    if (!error) {
                        const file = path.join(dir, 'unknown-' + r.kind + '-' + stamp(at) + '-' + r.w + 'x' + r.h + '.rgba.gz');
                        try { fs.writeFileSync(file + '.part', packed); fs.renameSync(file + '.part', file); lastAt[r.kind] = at; saved = true; } catch (e) { /* not written */ }
                    }
                    finish();
                }));
            });
        },
        status() { return { count: list().length }; },
        clear() { list().forEach((n) => { try { fs.unlinkSync(path.join(dir, n)); } catch (e) { /* gone */ } }); },
    };
}

module.exports = { createUnknowns, DIR, EVERY_MS, MAX_FILES };
