'use strict';
/**
 * seat_view.js - Bier Comfort's Move page (0.6.0): the seat seen from the side, facing left, as a rendered picture
 * (seat_art.js, made from projects/sound-drive/art/bier-comfort-seat/seat.html: our own drawing of a sport seat, no
 * BMW artwork), with the part that moves lit blue while its button is held. The buttons stand in two groups beside
 * it: the seat (tilt, height, slide) on the left, backrest and headrest on the right.
 *
 * Everything is in a 760 x 266 box (the card left of the memories); x, y are added by the caller. The picture covers
 * x 160-680 of it; the screen draws pictures opaque, so its background is the card colour.
 */
const zlib = require('zlib');
const ART = require('./seat_art');
let record = null;
try { record = require('./kit/record'); } catch (e) { record = null; }

// The buttons: motor, direction (1 plus, 2 minus), where, the arrow drawn, and what it does; group labels above pairs
const BUTTONS = [
    { m: 3, dir: 1, cx: 74, cy: 86, glyph: 'ccw', name: 'Seat tilt +' },
    { m: 3, dir: 2, cx: 130, cy: 86, glyph: 'cw', name: 'Seat tilt -' },
    { m: 1, dir: 1, cx: 74, cy: 160, glyph: 'up', name: 'Seat up' },
    { m: 1, dir: 2, cx: 130, cy: 160, glyph: 'down', name: 'Seat down' },
    { m: 0, dir: 1, cx: 74, cy: 234, glyph: 'left', name: 'Forward' },
    { m: 0, dir: 2, cx: 130, cy: 234, glyph: 'right', name: 'Back' },
    { m: 4, dir: 1, cx: 640, cy: 86, glyph: 'up', name: 'Headrest up' },
    { m: 4, dir: 2, cx: 696, cy: 86, glyph: 'down', name: 'Headrest down' },
    { m: 2, dir: 1, cx: 640, cy: 160, glyph: 'ccw', name: 'Backrest upright' },
    { m: 2, dir: 2, cx: 696, cy: 160, glyph: 'cw', name: 'Backrest back' },
];
const LABELS = [['Tilt', 102, 56, 3], ['Height', 102, 130, 1], ['Slide', 102, 204, 0], ['Headrest', 668, 56, 4], ['Backrest', 668, 130, 2]];
const R = 22;                    // button radius
// which picture while a motor runs: slide and height move the whole seat
const STATE_OF = { 0: 'all', 1: 'all', 2: 'back', 3: 'tilt', 4: 'head' };
const STATES = ['idle', 'all', 'tilt', 'back', 'head'];
const IMAGE_ID = 7301;           // + the state's index (ids of record.setImage, this app's own)

const C = { button: '#26262a', ring: '#3a3a3e', buttonOn: '#2f7df6', glyph: '#ffffff', off: '#1f1f22', glyphOff: '#5a5a60' };

/** A PNG (8 bit RGB or RGBA, not interlaced) -> { w, h, rgba }. Only for our own pictures. */
function decodePng(buf) {
    let pos = 8, w = 0, h = 0, type = 0;
    const idat = [];
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos), name = buf.toString('latin1', pos + 4, pos + 8), data = buf.slice(pos + 8, pos + 8 + len);
        if (name === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; if (data[8] !== 8 || data[12] !== 0) throw new Error('png: not 8 bit or interlaced'); }
        else if (name === 'IDAT') idat.push(data);
        else if (name === 'IEND') break;
        pos += 12 + len;
    }
    const bpp = type === 6 ? 4 : type === 2 ? 3 : 0;
    if (!bpp) throw new Error('png: colour type ' + type);
    const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
    const out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)], row = y * (stride + 1) + 1;
        for (let i = 0; i < stride; i++) {
            const x = raw[row + i], a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
            let v;
            if (f === 0) v = x;
            else if (f === 1) v = x + a;
            else if (f === 2) v = x + b;
            else if (f === 3) v = x + ((a + b) >> 1);
            else { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
            cur[i] = v & 255;
        }
        for (let px = 0; px < w; px++) {
            const o = (y * w + px) * 4, s = px * bpp;
            out[o] = cur[s]; out[o + 1] = cur[s + 1]; out[o + 2] = cur[s + 2]; out[o + 3] = bpp === 4 ? cur[s + 3] : 255;
        }
        cur.copy(prev);
    }
    return { w, h, rgba: out };
}

/** Bilinear resample of RGBA pixels to tw x th. */
function resample(src, sw, sh, tw, th) {
    if (sw === tw && sh === th) return src;
    const out = Buffer.alloc(tw * th * 4), fx = sw / tw, fy = sh / th;
    for (let y = 0; y < th; y++) {
        const sy = Math.max(0, Math.min(sh - 1, (y + 0.5) * fy - 0.5)), y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), wy = sy - y0;
        for (let x = 0; x < tw; x++) {
            const sx = Math.max(0, Math.min(sw - 1, (x + 0.5) * fx - 0.5)), x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), wx = sx - x0;
            const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, d = (y1 * sw + x1) * 4, o = (y * tw + x) * 4;
            for (let k = 0; k < 4; k++) {
                out[o + k] = Math.round((src[a + k] * (1 - wx) + src[b + k] * wx) * (1 - wy) + (src[c + k] * (1 - wx) + src[d + k] * wx) * wy);
            }
        }
    }
    return out;
}

// pictures made for a size: state -> 'w x h' (registered with record.setImage once, then drawn by id)
const made = {};
/** The picture's id for this state at this scale (the screen's own pixels: no blur, no blocks), or null. */
function picture(state, scale) {
    if (!record || typeof record.setImage !== 'function' || !ART.png[state]) return null;
    const s = scale > 0 ? scale : 1, tw = Math.round(ART.bw * s), th = Math.round(ART.bh * s), key = tw + 'x' + th;
    const id = IMAGE_ID + STATES.indexOf(state);
    if (made[state] !== key) {
        try {
            const p = decodePng(Buffer.from(ART.png[state], 'base64'));
            record.setImage(id, tw, th, resample(p.rgba, p.w, p.h, tw, th));
            made[state] = key;
        } catch (e) { return null; }
    }
    return id;
}

/** An arrow inside a button: straight (left/right/up/down) or turning (ccw/cw, for a backrest or tilt). */
function glyph(cv, cx, cy, kind, color) {
    const head = (x, y, dx, dy) => {
        const px = -dy, py = dx;
        cv.quad([[x + dx * 8, y + dy * 8], [x + px * 7, y + py * 7], [x + px * 7, y + py * 7], [x - px * 7, y - py * 7]], color);
    };
    if (kind === 'left' || kind === 'right' || kind === 'up' || kind === 'down') {
        const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[kind];
        cv.line(cx - d[0] * 9, cy - d[1] * 9, cx + d[0] * 3, cy + d[1] * 3, 4, color);
        head(cx + d[0] * 3, cy + d[1] * 3, d[0], d[1]);
        return;
    }
    const cw = kind === 'cw', r = 9, oy = cy + 4;
    cv.arc(cx, oy, r - 2, r + 2, 300, 420, color);
    const end = (cw ? 60 : 300) * Math.PI / 180;
    const ex = cx + Math.sin(end) * r, ey = oy - Math.cos(end) * r;
    head(ex, ey, Math.cos(end) * (cw ? 1 : -1), Math.sin(end) * (cw ? 1 : -1));
}

/**
 * Draws the seat and its buttons at (x, y). motors: [{ m, fitted, usable }] from the seat module; held: the button being
 * held ({ m, dir }) or null; label(text, x, y): draws a group's name (optional). Returns the buttons drawn:
 * [{ x, y, w, h, m, dir, usable, name }] (their square around the circle, for the touch).
 */
function drawSeat(cv, x, y, motors, held, label) {
    const state = held ? STATE_OF[held.m] || 'idle' : 'idle';
    const id = typeof cv.image === 'function' ? picture(state, cv.textScale) : null;
    if (id !== null) cv.image(id, x + ART.x, y, ART.bw, ART.bh);
    const shown = (m) => { const mot = motors[m]; return mot && !(mot.fitted === false && !mot.usable); };
    if (label) LABELS.forEach(([text, lx, ly, m]) => { if (shown(m)) label(text, x + lx, y + ly); });
    const drawn = [];
    BUTTONS.forEach((b) => {
        const mot = motors[b.m];
        if (!shown(b.m)) return;                                            // not fitted: no button
        const on = !!(held && held.m === b.m && held.dir === b.dir), usable = !!mot.usable;
        const cx = x + b.cx, cy = y + b.cy;
        cv.circle(cx, cy, R, on ? C.buttonOn : usable ? C.button : C.off);
        if (!on) cv.arc(cx, cy, R - 1.2, R, 0, 360, usable ? C.ring : C.off);
        glyph(cv, cx, cy, b.glyph, usable ? C.glyph : C.glyphOff);
        drawn.push({ x: cx - R, y: cy - R, w: 2 * R, h: 2 * R, m: b.m, dir: b.dir, usable, name: b.name });
    });
    return drawn;
}

module.exports = { drawSeat, BUTTONS, LABELS, R, decodePng, resample, picture };
