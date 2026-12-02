'use strict';
/**
 * bier_cluster.js - Bier Cluster: an own design over the whole 1920 x 720 cluster (Bier Cockpit 0.15.0).
 *
 * The design (Nathan's "Aurora"): a speed ring on the left with Waze's limit in its gap, the CarPlay map in a glass
 * window in the middle, the route cards above and below it, a big music card with the album art on the right, the
 * RPM ring when the engine runs and the Power % ring when the car is electric. The background is one half-size layer
 * with a see-through hole where the hosted map shows (the map is drawn under every layer of this app, so the layer
 * leaves it open: the same way bimmer-lab/apps (MIT) lays out its map themes). BMW's bottom strip (y >= 660: gear,
 * range, clock, warning lights such as the seat belt) is never covered.
 *
 * Only drawing lives here: overlay_renderer.js owns the layers and the uploads. Colours are RGBA arrays.
 */

const KEEP_Y = 660;                              // BMW's own bottom strip starts here
const HOLE = { x: 650, y: 120, w: 640, h: 380, r: 30, outset: 14 };     // the map window
const RING = { cx: 300, cy: 290, speedR: 225, outerR: 272, a0: 225, sweep: 270 };    // inside the 600 x 600 speed layer
const LAYERS = {
    bg: { x: 0, y: 0, w: 1920, h: 720, iw: 960, ih: 360 },
    rings: { x: 30, y: 70, w: 600, h: 500 },
    speed: { x: 30, y: 70, w: 600, h: 590 },
    num: { x: 160, y: 262, w: 340, h: 188 },             // the big speed number, so it can change at once
    right: { x: 1440, y: 100, w: 400, h: 560 },
    turn: { x: 760, y: 52, w: 420, h: 100 },
    alert: { x: 950, y: 466, w: 330, h: 64 },
    temps: { x: 690, y: 548, w: 540, h: 70 },
};
const COL = {
    accent: [77, 163, 255, 255], text: [234, 242, 255, 255], muted: [142, 160, 188, 255], card: [15, 22, 38, 255],
    red: [255, 69, 58, 255], amber: [255, 159, 10, 255], green: [48, 209, 88, 255], rpm: [255, 138, 61, 255],
    sign: [246, 248, 251, 255], ink: [16, 20, 28, 255], clear: [0, 0, 0, 0],
};
const BOLD = { font: 'bold', literal: true };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const withA = (c, a) => [c[0], c[1], c[2], a];

/** Layer rectangles (the half-size background is stored at 960 x 360, shown at 1920 x 720). */
function layout(keepStrip) {
    const l = {};
    Object.keys(LAYERS).forEach((k) => { l[k] = Object.assign({}, LAYERS[k]); });
    if (keepStrip !== false) { l.bg.h = KEEP_Y; l.bg.ih = KEEP_Y / 2; }
    return l;
}

/** Where the hosted map goes: a little larger than the hole (0.15.5). The map is drawn under the background, so the
 * background hides what sticks out, and no edge of BMW's own map shows between the map and the window's rim. */
function mapRect() {
    const o = HOLE.outset;
    return { x: HOLE.x - o, y: HOLE.y - o, w: HOLE.w + 2 * o, h: HOLE.h + 2 * o };
}

/** Make a rounded rectangle see-through (anti-aliased) in a canvas that shows 1920 x 720 at scale k. */
function punch(cv, k, x, y, w, h, r) {
    const d = cv.d, x0 = Math.max(0, Math.floor(x * k) - 1), x1 = Math.min(cv.w, Math.ceil((x + w) * k) + 1);
    const y0 = Math.max(0, Math.floor(y * k) - 1), y1 = Math.min(cv.h, Math.ceil((y + h) * k) + 1);
    const hw = w * k / 2, hh = h * k / 2, rr = r * k, cx = (x + w / 2) * k, cy = (y + h / 2) * k;
    for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
            const qx = Math.abs(px + 0.5 - cx) - (hw - rr), qy = Math.abs(py + 0.5 - cy) - (hh - rr);
            const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
            const cov = clamp(0.5 - dist, 0, 1);
            if (cov <= 0) continue;
            const i = (py * cv.w + px) * 4;
            d[i + 3] = Math.round(d[i + 3] * (1 - cov));
        }
    }
}

/** The ring's ticks, at scale k, around (cx, cy). */
function ticks(cv, cx, cy, r, k, col) {
    for (let i = 0; i <= 24; i++) {
        const a = (RING.a0 + i * RING.sweep / 24) * Math.PI / 180, major = i % 3 === 0, len = major ? 26 : 13;
        const sx = Math.sin(a), sy = -Math.cos(a);
        cv.line((cx + sx * r) * k, (cy + sy * r) * k, (cx + sx * (r - len)) * k, (cy + sy * (r - len)) * k, (major ? 1.6 : 1) * k * 1.6, withA(col, major ? 150 : 80));
    }
}

/** The static background: gradient, glow around the map window, empty ring tracks, and the hole for the map. */
function paintBackground(cv, keepStrip) {
    const k = cv.w / 1920, bottom = keepStrip === false ? 720 : KEEP_Y;
    cv.clear(COL.clear);
    cv.gradientRect(0, 0, cv.w, bottom * k, [[0, [18, 31, 58, 255]], [0.55, [9, 15, 28, 255]], [1, [4, 7, 14, 255]]]);
    // glow around the window: wide and faint, tighter and brighter
    const g = [[34, 14], [22, 26], [12, 48], [5, 90]];
    g.forEach((s) => cv.strokeRoundRect((HOLE.x - s[0]) * k, (HOLE.y - s[0]) * k, (HOLE.w + 2 * s[0]) * k, (HOLE.h + 2 * s[0]) * k, (HOLE.r + s[0]) * k, s[0] * k * 0.7, withA(COL.accent, s[1])));
    // the speed ring track and the outer track, at their place in the panel
    const cx = LAYERS.speed.x + RING.cx, cy = LAYERS.speed.y + RING.cy;
    cv.arc(cx * k, cy * k, (RING.speedR - 11) * k, (RING.speedR + 11) * k, RING.a0, RING.a0 + RING.sweep, [255, 255, 255, 20], { round: true });
    cv.arc(cx * k, cy * k, (RING.outerR - 6) * k, (RING.outerR + 6) * k, RING.a0, RING.a0 + RING.sweep, [255, 255, 255, 16], { round: true });
    ticks(cv, cx, cy, RING.speedR + 30, k, COL.accent);
    punch(cv, k, HOLE.x, HOLE.y, HOLE.w, HOLE.h, HOLE.r);
    return cv;
}

/** A glowing value arc: wide faint, narrower, solid. a0..a1 in degrees clockwise from 12 o'clock. */
function glowArc(cv, cx, cy, r, w, a0, a1, col) {
    if (a1 - a0 < 0.5) return;
    cv.arc(cx, cy, r - w * 1.4, r + w * 1.4, a0, a1, withA(col, 34), { round: true });
    cv.arc(cx, cy, r - w * 0.95, r + w * 0.95, a0, a1, withA(col, 70), { round: true });
    cv.arc(cx, cy, r - w / 2, r + w / 2, a0, a1, col, { round: true });
}

/* ---- the two value rings: their own layer, so they can move at 25 frames a second ----
 * Redrawing and sending the whole speed layer for every step made the stripes jump (about 4 steps a second). Each
 * ring's pixels are listed once, sorted by angle; a step only rewrites the pixels between the old and the new tip. */
const RING_BANDS = [{ r: RING.speedR, w: 22 }, { r: RING.outerR, w: 10 }];      // 0 speed, 1 RPM / Power

/** Where the rings should be for these readings: degrees from the ring's start, and the colour. */
function ringTargets(st) {
    const sweep = RING.sweep, speed = typeof st.speed === 'number' && isFinite(st.speed) ? st.speed : null;
    const over = typeof st.limit === 'number' && speed !== null && Math.round(speed) > st.limit;
    const inner = { lo: 0, hi: speed === null ? 0 : sweep * clamp(speed / 260, 0, 1), col: over ? COL.red : COL.accent };
    let outer;
    if (st.engineOn) {
        const f = clamp((st.rpm || 0) / (st.redlineRpm || 6500), 0, 1);
        outer = { lo: 0, hi: sweep * f, col: f > 0.92 ? COL.red : COL.rpm };
    } else {
        const pct = clamp(Math.abs(st.hvKw || 0) / (st.maxKw || 100), 0, 1), regen = (st.hvKw || 0) < -0.3, half = sweep / 2;
        outer = regen ? { lo: half - half * pct, hi: half, col: COL.green } : { lo: half, hi: half + half * pct, col: COL.accent };
    }
    return [inner, outer];
}

class RingPainter {
    constructor(Canvas, w, h) {
        this.Canvas = Canvas;
        this.w = w; this.h = h;
        this.templates = new Map();
        this.bands = RING_BANDS.map((band) => {
            const list = [], reach = band.w * 1.4 + 1;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const dx = x + 0.5 - RING.cx, dy = y + 0.5 - RING.cy;
                    if (Math.abs(Math.sqrt(dx * dx + dy * dy) - band.r) > reach) continue;
                    const t = (Math.atan2(dx, -dy) * 180 / Math.PI - RING.a0 + 720) % 360;
                    if (t <= RING.sweep) list.push([t, (y * w + x) * 4, x, y]);
                }
            }
            list.sort((a, b) => a[0] - b[0]);
            return {
                t: Float32Array.from(list, (p) => p[0]), at: Int32Array.from(list, (p) => p[1]),
                x: Int16Array.from(list, (p) => p[2]), y: Int16Array.from(list, (p) => p[3]),
            };
        });
        this.reset();
    }

    /** The canvas is empty again (new layer). */
    reset() { this.drawn = RING_BANDS.map(() => ({ lo: 0, hi: 0, col: '' })); }

    /** The whole ring in one colour, drawn once; steps copy their pixels from it. */
    _template(i, col) {
        const key = i + ':' + col.join(',');
        let cv = this.templates.get(key);
        if (!cv) {
            const { r, w } = RING_BANDS[i], a0 = RING.a0, a1 = RING.a0 + RING.sweep;
            cv = new this.Canvas(this.w, this.h);
            cv.clear(COL.clear);
            cv.arc(RING.cx, RING.cy, r - w * 1.4, r + w * 1.4, a0, a1, withA(col, 34));
            cv.arc(RING.cx, RING.cy, r - w * 0.95, r + w * 0.95, a0, a1, withA(col, 70));
            cv.arc(RING.cx, RING.cy, r - w / 2, r + w / 2, a0, a1, col);
            this.templates.set(key, cv);
        }
        return cv.d;
    }

    /** The template's colour at 0, 1, 2 ... px from the middle of the band: what a round end looks like. */
    _profile(i, col) {
        const src = this._template(i, col), { r, w } = RING_BANDS[i], out = [];
        for (let d = 0; d <= Math.ceil(w * 1.4); d++) {
            const o = ((Math.floor(RING.cy - r - d)) * this.w + RING.cx) * 4;
            out.push([src[o], src[o + 1], src[o + 2], src[o + 3]]);
        }
        return out;
    }

    /** The pixels of a round end at angle `end`: those within reach of its middle and outside lo..hi. */
    _cap(i, end, lo, hi, each) {
        const { r, w } = RING_BANDS[i], reach = Math.ceil(w * 1.4), rad = (RING.a0 + end) * Math.PI / 180;
        const tx = RING.cx + Math.sin(rad) * r, ty = RING.cy - Math.cos(rad) * r;
        for (let y = Math.max(0, Math.floor(ty - reach)); y <= Math.min(this.h - 1, Math.ceil(ty + reach)); y++) {
            for (let x = Math.max(0, Math.floor(tx - reach)); x <= Math.min(this.w - 1, Math.ceil(tx + reach)); x++) {
                const dist = Math.round(Math.hypot(x + 0.5 - tx, y + 0.5 - ty));
                if (dist > reach) continue;
                const t = (Math.atan2(x + 0.5 - RING.cx, RING.cy - y - 0.5) * 180 / Math.PI - RING.a0 + 720) % 360;
                const radial = Math.abs(Math.hypot(x + 0.5 - RING.cx, y + 0.5 - RING.cy) - r);
                if (t >= lo && t < hi && t <= RING.sweep && radial <= w * 1.4 + 1) continue;     // the band itself (as listed)
                each(x, y, dist);
            }
        }
    }

    /** Move ring i to lo..hi in this colour on cv. Returns the changed rectangle, or null. */
    set(cv, i, lo, hi, col) {
        const was = this.drawn[i], name = col.join(','), band = this.bands[i];
        if (was.col === name && was.lo === lo && was.hi === hi) return null;
        const src = this._template(i, col), d = cv.d;
        let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
        const put = (o, x, y, r, g, b, a) => {
            if (d[o] === r && d[o + 1] === g && d[o + 2] === b && d[o + 3] === a) return;
            d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        };
        // an end that did not move keeps its round cap; a short arc's two caps overlap, so both are redone
        const redo = was.col !== name || hi - lo < 20 || was.hi - was.lo < 20;
        const ends = ['lo', 'hi'].filter((end) => redo || was[end] !== (end === 'lo' ? lo : hi));
        const next = { lo, hi };
        // where the old caps were: back to nothing (the band pass below fills what the new arc covers)
        const old = new Map();
        if (was.hi - was.lo >= 0.5) {
            ends.forEach((end) => this._cap(i, was[end], was.lo, was.hi, (x, y) => {
                const o = (y * this.w + x) * 4;
                old.set(o, [x, y, d[o], d[o + 1], d[o + 2], d[o + 3]]);
                d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0;
            }));
        }
        const ranges = was.col === name
            ? [[Math.min(lo, was.lo), Math.max(lo, was.lo)], [Math.min(hi, was.hi), Math.max(hi, was.hi)]]
            : [[Math.min(lo, was.lo), Math.max(hi, was.hi)]];
        this.drawn[i] = { lo, hi, col: name };
        for (const [from, to] of ranges) {
            if (to <= from) continue;
            let a = 0, b = band.t.length;
            while (a < b) { const m = (a + b) >> 1; if (band.t[m] < from) a = m + 1; else b = m; }
            for (let k = a; k < band.t.length && band.t[k] <= to; k++) {
                const o = band.at[k];
                if (band.t[k] >= lo && band.t[k] < hi) put(o, band.x[k], band.y[k], src[o], src[o + 1], src[o + 2], src[o + 3]);
                else put(o, band.x[k], band.y[k], 0, 0, 0, 0);
            }
        }
        if (hi - lo >= 0.5) {
            const profile = this._profile(i, col);
            ends.forEach((end) => this._cap(i, next[end], lo, hi, (x, y, dist) => {
                const o = (y * this.w + x) * 4, p = profile[dist];
                if (p[3] <= d[o + 3]) return;
                const before = old.get(o);
                if (before) { d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = p[3]; } else put(o, x, y, p[0], p[1], p[2], p[3]);
            }));
        }
        old.forEach(([x, y, r, g, b, a], o) => {
            if (d[o] === r && d[o + 1] === g && d[o + 2] === b && d[o + 3] === a) return;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        });
        return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }
}


/* ---- the rings on the car's GPU (0.15.5) ----
 * How bimmer-lab/apps (MIT) makes its cluster themes smooth: gauges are cluster-render "effect" layers, a fragment shader
 * drawn by the cluster itself, and the app only sends the value. Here the value is not even sent per frame: an
 * `animate` of the uniform (PROTOCOL.md "Animations") lets the renderer move it between two readings on every frame it
 * draws, and nothing waits for the upload budget the map needs. Their approach, our own shader. */
const RING_FS = [
    'precision mediump float;',
    'varying vec2 v_uv;',
    'uniform vec4 u_ang;',          // inner ring lo, hi; outer ring lo, hi: degrees from the ring's start, clockwise
    'uniform vec3 u_cin;',          // inner ring colour, 0..1
    'uniform vec3 u_cout;',         // outer ring colour
    'const vec2 SIZE = vec2(' + LAYERS.rings.w + '.0, ' + LAYERS.rings.h + '.0);',
    'const vec2 C = vec2(' + RING.cx + '.0, ' + RING.cy + '.0);',
    'const float A0 = ' + RING.a0 + '.0;',
    'const float SWEEP = ' + RING.sweep + '.0;',
    // distance from p to the arc of radius r between lo and hi (degrees from A0), round ends
    'float arcDist(vec2 p, float r, float lo, float hi) {',
    '    vec2 d = p - C;',
    '    float t = mod(degrees(atan(d.x, -d.y)) - A0 + 720.0, 360.0);',
    '    if (t >= lo && t <= hi && t <= SWEEP) return abs(length(d) - r);',
    '    float a = radians(A0 + lo), b = radians(A0 + hi);',
    '    vec2 pa = C + vec2(sin(a), -cos(a)) * r, pb = C + vec2(sin(b), -cos(b)) * r;',
    '    return min(length(p - pa), length(p - pb));',
    '}',
    // glowArc's three strokes (alpha 34, 70, 255) over each other
    'float glow(float d, float w) {',
    '    float a1 = clamp(w * 1.4 - d + 0.5, 0.0, 1.0) * 0.1333;',
    '    float a2 = clamp(w * 0.95 - d + 0.5, 0.0, 1.0) * 0.2745;',
    '    float a3 = clamp(w * 0.5 - d + 0.5, 0.0, 1.0);',
    '    return 1.0 - (1.0 - a1) * (1.0 - a2) * (1.0 - a3);',
    '}',
    'void main() {',
    '    vec2 p = v_uv * SIZE;',
    '    float ai = u_ang.y - u_ang.x > 0.5 ? glow(arcDist(p, ' + RING.speedR + '.0, u_ang.x, u_ang.y), 22.0) : 0.0;',
    '    float ao = u_ang.w - u_ang.z > 0.5 ? glow(arcDist(p, ' + RING.outerR + '.0, u_ang.z, u_ang.w), 10.0) : 0.0;',
    '    float a = 1.0 - (1.0 - ai) * (1.0 - ao);',
    '    if (a <= 0.0) { gl_FragColor = vec4(0.0); return; }',
    '    gl_FragColor = vec4((u_cin * ai + u_cout * ao) / max(ai + ao, 0.0001), a);',
    '}',
].join('\n');

/** The values the shader takes for these ring targets (see ringTargets): u_ang and the two colours. */
function ringUniforms(targets) {
    const c = (col) => [col[0] / 255, col[1] / 255, col[2] / 255];
    return { ang: [targets[0].lo, targets[0].hi, targets[1].lo, targets[1].hi], cin: c(targets[0].col), cout: c(targets[1].col) };
}

/**
 * Feeds the GPU rings: each new reading becomes a short animation from where the ring is now (as the renderer plays
 * it) to the reading, so the cluster moves it on every frame it draws. `send(keys)` gets 'ms:v,v,v,v ...' keys.
 */
class RingAnimator {
    constructor(glideMs) {
        this.glideMs = glideMs || 140;
        this.from = null; this.to = null; this.at = 0;
        // 0.15.7: the renderer starts an animation when its message arrives, a little after it is sent. A new one is sent
        // at most every SPACING ms (so the last one has mostly played) and starts where the ring was LAG ms ago, so the
        // first key is never ahead of the ring and it does not step forward
        this.spacing = Math.round(this.glideMs * 0.7);
        this.lag = 25;
    }

    /** Where the renderer has the ring now. */
    now(t) {
        if (!this.to) return null;
        const f = clamp((t - this.at) / this.glideMs, 0, 1);
        return this.to.map((v, i) => this.from[i] + (v - this.from[i]) * f);
    }

    /** A new target: the keys to send, or null when it is (nearly) where it goes already. */
    target(ang, t) {
        if (this.to && ang.every((v, i) => Math.abs(v - this.to[i]) < 0.05)) return null;
        if (this.to && t - this.at < this.spacing) return null;
        const cur = this.now(t - this.lag) || ang;
        this.from = cur; this.to = ang.slice(); this.at = t;
        const k = (v) => v.map((x) => Math.round(x * 100) / 100).join(',');
        return '0:' + k(cur) + ' ' + this.glideMs + ':' + k(ang);
    }
}

/** Eases the rings towards their targets (about 0.1 s behind), so slow readings still move fluently. */
class RingMotion {
    constructor() { this.now = [{ lo: 0, hi: 0 }, { lo: 0, hi: 0 }]; }

    step(targets, dtMs) {
        const k = 1 - Math.exp(-clamp(dtMs, 0, 500) / 110);
        return targets.map((t, i) => {
            const c = this.now[i];
            ['lo', 'hi'].forEach((end) => { c[end] = Math.abs(t[end] - c[end]) < 0.2 ? t[end] : c[end] + (t[end] - c[end]) * k; });
            return { lo: c.lo, hi: c.hi, col: t.col };
        });
    }
}

/* ---- the speed number on the GPU (0.15.6) ----
 * cluster-render draws text itself (a `font` from an r8 glyph atlas, a `text` layer whose string is set): a new speed
 * is a few bytes, no pixels. Its limits are the service's, not 128 px: an atlas up to 2048 x 2048, a line up to 2048
 * px. The atlas is drawn here with the same Canvas font as paintNumber, so both ways look the same. */
const NUMBER = { size: 210, chars: '-0123456789', pad: 6 };

/** The number's glyph atlas: { w, h, pixels (r8), line, baselineY, glyphs } for cr.font(). */
function numberFont(Canvas) {
    const { size, chars, pad } = NUMBER, opts = { font: 'bold', literal: true };
    const probe = new Canvas(16, 16);
    const adv = Array.from(chars, (ch) => Math.max(1, Math.round(probe.textWidth(ch, size, opts))));
    // draw every glyph on one baseline to find how far up and down they reach
    const base = Math.round(size * 1.1), tall = Math.round(size * 1.5);
    const cellW = adv.map((a) => a + 2 * pad), stripW = cellW.reduce((a, b) => a + b, 0);
    const strip = new Canvas(stripW, tall);
    strip.clear([0, 0, 0, 0]);
    let x = 0;
    chars.split('').forEach((ch, i) => { strip.text(ch, x + pad, base, size, [255, 255, 255, 255], opts); x += cellW[i]; });
    let top = tall, bottom = 0;
    for (let y = 0; y < tall; y++) for (let xx = 0; xx < stripW; xx++) {
        if (strip.d[(y * stripW + xx) * 4 + 3]) { if (y < top) top = y; if (y > bottom) bottom = y; }
    }
    top = Math.max(0, top - 2); bottom = Math.min(tall - 1, bottom + 2);
    const line = bottom - top + 1;
    // shelf-pack the cells into an atlas whose width is a power of two (rows 4-byte aligned for GL_R8)
    let w = 256;
    while (w < 2048 && w < Math.max(...cellW) + 4) w *= 2;
    while (w < 2048 && Math.ceil(stripW / w) * (line + 2) > w) w *= 2;
    const at = [];
    let cx = 2, cy = 2;
    cellW.forEach((cw) => { if (cx + cw + 2 > w) { cx = 2; cy += line + 2; } at.push([cx, cy]); cx += cw + 2; });
    const h = (cy + line + 2 + 3) & ~3;
    const pixels = Buffer.alloc(w * h);
    let sx = 0;
    const glyphs = chars.split('').map((ch, i) => {
        const [ax, ay] = at[i];
        for (let y = 0; y < line; y++) for (let xx = 0; xx < cellW[i]; xx++) {
            pixels[(ay + y) * w + ax + xx] = strip.d[((top + y) * stripW + sx + xx) * 4 + 3];
        }
        sx += cellW[i];
        return ch.charCodeAt(0) + ':' + [ax, ay, cellW[i], line, -pad, 0, adv[i]].join(',');
    });
    return { w, h, pixels, line, baselineY: base - top, glyphs: glyphs.join(' ') };
}

/** Where the number's baseline is on the panel, and its centre. */
function numberAnchor() {
    return { x: LAYERS.speed.x + RING.cx, baseline: LAYERS.speed.y + RING.cy + 76 };
}

/** The big speed number, in its own layer (it sits where paintSpeed leaves room). */
function paintNumber(cv, speed, over) {
    cv.clear(COL.clear);
    const a = numberAnchor(), x = a.x - LAYERS.num.x, y = a.baseline - LAYERS.num.y;
    cv.text(speed === null ? '--' : String(speed), x, y, NUMBER.size, over ? COL.red : COL.text, { font: 'bold', align: 'center', literal: true });
}

/** The words under the speed, the RPM or Power words and the limit sign (the rings are their own layer, see RingPainter). */
function paintSpeed(cv, st) {
    cv.clear(COL.clear);
    const { cx, cy } = RING;
    const speed = st.speed === null || st.speed === undefined ? null : Math.round(st.speed);
    const over = st.limit !== null && st.limit !== undefined && speed !== null && speed > st.limit;
    cv.text('km/u', cx, cy + 122, 38, COL.muted, { font: 'bold', align: 'center', literal: true });
    if (st.engineOn) {
        cv.text(Math.round((st.rpm || 0) / 10) * 10 + ' rpm', cx, cy + 166, 36, COL.rpm, { font: 'bold', align: 'center', literal: true });
    } else {
        const regen = (st.hvKw || 0) < -0.3;
        const kw = st.hvKw === null || st.hvKw === undefined ? '--' : Math.abs(Math.round(st.hvKw));
        cv.text((regen ? 'Terugwinnen ' : 'Elektrisch ') + kw + ' kW', cx, cy + 166, 34, regen ? COL.green : COL.accent, { font: 'bold', align: 'center', literal: true });
    }
    // the limit sign in the gap under the ring
    const sx = cx, sy = cy + 244, r = 44;
    cv.arc(sx, sy, r, r + 10, 0, 360, withA(over ? COL.red : COL.amber, 40));
    if (st.limit === null || st.limit === undefined) {
        cv.arc(sx, sy, r * 0.76, r, 0, 360, [96, 99, 106, 255]);
    } else {
        cv.arc(sx, sy, 0, r, 0, 360, [226, 0, 26, 255]);
        cv.arc(sx, sy, 0, r * 0.76, 0, 360, COL.sign);
        const s = String(st.limit);
        cv.text(s, sx, sy + (s.length > 2 ? 14 : 17), s.length > 2 ? 42 : 52, COL.ink, { font: 'bold', align: 'center', literal: true });
    }
}

function fit(cv, text, maxW, size, opts) {
    let s = size;
    while (s > 14 && cv.textWidth(text, s, opts) > maxW) s -= 2;
    return s;
}

/** A text that never leaves its box: smaller first, then cut with an ellipsis. */
function fitText(cv, text, x, y, maxW, size, col, opts) {
    let s = fit(cv, text, maxW, size, opts), str = String(text);
    if (cv.textWidth(str, s, opts) > maxW) {
        while (str.length > 1 && cv.textWidth(str + '…', s, opts) > maxW) str = str.slice(0, -1);
        str += '…';
    }
    cv.text(str, x, y, s, col, opts);
}

/** A small ring meter: value fraction, a big number and a label under it. */
function smallRing(cv, cx, cy, r, frac, col, value, label) {
    cv.arc(cx, cy, r - 5, r + 5, RING.a0, RING.a0 + RING.sweep, [255, 255, 255, 22], { round: true });
    if (frac !== null) glowArc(cv, cx, cy, r, 5, RING.a0, RING.a0 + RING.sweep * clamp(frac, 0, 1), col);
    cv.text(value, cx, cy + 12, 32, COL.text, { font: 'bold', align: 'center', literal: true });
    cv.text(label, cx, cy + r + 34, 24, COL.muted, { font: 'bold', align: 'center', literal: true });
}

/**
 * The right column (its own layer at 1440, 100). The top right of the cluster is cut by the display's slanted corner
 * (Nathan's photos, 2 Dec 2026: the visible edge runs from x 1593 at y 25 to x 1920 at y 215), so the arrival card is
 * narrow and sits under y 118, and the music card starts at y 224. BMW's own parking-brake lamp sits at x ~1877.
 */
function paintRight(cv, st, blit) {
    cv.clear(COL.clear);
    const w = cv.w, text = BOLD;
    // arrival
    cv.roundRect(0, 18, 290, 92, 28, COL.card);
    cv.strokeRoundRect(0, 18, 290, 92, 28, 1.5, withA(COL.accent, 190));
    if (st.eta && (st.eta.text || st.eta.remain)) {
        cv.text(st.eta.text || '--:--', 28, 68, 40, COL.text, text);
        if (st.eta.remain) fitText(cv, st.eta.remain, 28, 98, 290 - 28 - 18, 26, COL.muted, text);
    } else {
        cv.text('Geen route', 28, 74, 30, COL.muted, text);
    }
    // music card
    const my = 124, mh = 258, m = st.media;
    cv.roundRect(0, my, w, mh, 30, COL.card);
    cv.strokeRoundRect(0, my, w, mh, 30, 1.5, withA(COL.accent, 190));
    const art = { x: 22, y: my + 18, s: 176 };
    if (m && m.cover && m.cover.d && blit) blit(cv, art.x, art.y, m.cover, 22);
    else {
        cv.roundRect(art.x, art.y, art.s, art.s, 22, [45, 125, 255, 255]);
        cv.arc(art.x + 88, art.y + 88, 0, 46, 0, 360, [255, 255, 255, 60]);
        cv.text('♪', art.x + 88, art.y + 120, 96, [255, 255, 255, 255], { font: 'bold', align: 'center', literal: true });
    }
    const tx = art.x + art.s + 18, tw = w - tx - 16;
    const title = (m && m.title) || 'Geen muziek', artist = (m && m.artist) || '', album = (m && m.album) || '';
    fitText(cv, title, tx, my + 62, tw, 30, COL.text, text);
    if (artist) fitText(cv, artist, tx, my + 102, tw, 26, COL.muted, text);
    if (album) fitText(cv, album, tx, my + 136, tw, 22, withA(COL.muted, 200), text);
    const paused = Boolean(m && m.playing === false);
    if (paused) {
        cv.roundRect(tx, my + 154, Math.min(tw, 150), 34, 17, withA(COL.amber, 46));
        cv.text('Gepauzeerd', tx + 14, my + 179, 22, COL.amber, text);
    }
    const by = my + 206, bw = w - 44, f = m && m.totalSec > 0 ? clamp((m.totalSec - (m.remainSec || 0)) / m.totalSec, 0, 1) : 0;
    cv.roundRect(22, by, bw, 9, 4, [255, 255, 255, 34]);
    if (f > 0.01) cv.roundRect(22, by, Math.max(9, bw * f), 9, 4, paused ? withA(COL.amber, 220) : COL.accent);
    if (m && m.totalSec > 0) {
        const el = Math.max(0, Math.round(m.totalSec - (m.remainSec || 0)));
        cv.text(Math.floor(el / 60) + ':' + ('0' + (el % 60)).slice(-2), 22, by + 34, 22, COL.muted, text);
        const tt = Math.round(m.totalSec);
        cv.text(Math.floor(tt / 60) + ':' + ('0' + (tt % 60)).slice(-2), w - 22, by + 34, 22, COL.muted, { font: 'bold', align: 'right', literal: true });
    }
    // accu and range
    const cy = 452;
    smallRing(cv, 100, cy, 46, st.soc === null || st.soc === undefined ? null : st.soc / 100, COL.green, st.soc === null || st.soc === undefined ? '--' : Math.round(st.soc) + '%', st.rangeE ? 'Accu · ' + Math.round(st.rangeE) + ' km' : 'Accu');
    smallRing(cv, 300, cy, 46, st.rangeF === null || st.rangeF === undefined ? null : st.rangeF / 650, COL.amber, st.rangeF === null || st.rangeF === undefined ? '--' : String(Math.round(st.rangeF)), 'km benzine');
}

/** A turn icon drawn here: kinds as Bier Route's reader names them (left, right, straight, fork-left/right, roundabout, ...). */
function turnIcon(cv, turn, cx, cy, sc) {
    const fg = [244, 248, 255, 255], dim = [108, 126, 150, 255], k = sc || 1, kind = turn.kind || 'other';
    const head = (x, y, dx, dy) => {       // an arrow head at (x, y) pointing along (dx, dy)
        const px = -dy, py = dx, L = 15 * k, W = 11 * k;
        cv.convex([[x + dx * L, y + dy * L], [x + px * W, y + py * W], [x - px * W, y - py * W]], fg);
    };
    const bend = (dir) => {                 // up, then to a side
        cv.polyline([[cx, cy + 30 * k], [cx, cy - 4 * k], [cx + dir * 22 * k, cy - 24 * k]], 8 * k, fg);
        head(cx + dir * 22 * k, cy - 24 * k, dir * 0.64, -0.77);
    };
    if (kind === 'left') bend(-1);
    else if (kind === 'right') bend(1);
    else if (kind === 'fork-left' || kind === 'fork-right') {
        const dir = kind === 'fork-left' ? -1 : 1;
        cv.polyline([[cx - dir * 6 * k, cy + 30 * k], [cx - dir * 6 * k, cy - 2 * k], [cx + dir * 16 * k, cy - 24 * k]], 8 * k, fg);
        head(cx + dir * 16 * k, cy - 24 * k, dir * 0.64, -0.77);
        cv.polyline([[cx - dir * 6 * k, cy - 2 * k], [cx - dir * 12 * k, cy - 22 * k]], 5 * k, dim);
    } else if (kind === 'roundabout') {
        cv.arc(cx, cy - 4 * k, 15 * k, 23 * k, 0, 360, dim);
        cv.polyline([[cx, cy + 30 * k], [cx, cy + 16 * k]], 7 * k, fg);
        cv.arc(cx, cy - 4 * k, 15 * k, 23 * k, 20, 140, fg);
        if (turn.exit) cv.text(String(turn.exit), cx, cy + 6 * k, 22 * k, fg, { font: 'bold', align: 'center', literal: true });
    } else {
        cv.polyline([[cx, cy + 30 * k], [cx, cy - 16 * k]], 8 * k, fg);
        head(cx, cy - 16 * k, 0, -1);
    }
}

/** The turn pill above the map: icon, distance, street. turn = { kind, exit, dist, road, guide }; guide uses the renderer's own arrow. */
function paintTurn(cv, turn, drawArrow) {
    cv.clear(COL.clear);
    if (!turn) return false;
    const w = cv.w, h = cv.h;
    cv.roundRect(0, 4, w, h - 8, (h - 8) / 2, COL.card);
    cv.strokeRoundRect(0, 4, w, h - 8, (h - 8) / 2, 1.5, withA(COL.accent, 220));
    if (turn.guide && drawArrow) drawArrow(cv, turn.guide, 58, h / 2, 0.8, [244, 248, 255, 255], [108, 126, 150, 225]);
    else turnIcon(cv, turn, 58, h / 2 + 2, 0.9);
    const dist = turn.dist || '--';
    cv.text(dist, 112, turn.road ? 52 : 62, 40, COL.text, BOLD);
    const road = turn.road ? String(turn.road).trim() : '';
    if (road) fitText(cv, road, 112, 82, w - 112 - 24, 24, COL.muted, BOLD);
    return true;
}

/** A Waze alert chip under the map: warning triangle, kind and distance. */
function paintAlert(cv, alert) {
    cv.clear(COL.clear);
    if (!alert) return false;
    const w = cv.w, h = cv.h;
    cv.roundRect(0, 2, w, h - 4, (h - 4) / 2, [58, 42, 6, 255]);
    cv.strokeRoundRect(0, 2, w, h - 4, (h - 4) / 2, 1.5, COL.amber);
    cv.convex([[34, 14], [52, 46], [16, 46]], COL.amber);
    cv.text('!', 34, 44, 24, [58, 42, 6, 255], { font: 'bold', align: 'center', literal: true });
    const label = (alert.label || 'Melding') + (alert.distance ? '  ' + alert.distance : '');
    cv.text(label, 66, 43, fit(cv, label, w - 66 - 20, 30, BOLD), COL.amber, BOLD);
    return true;
}

/** One quiet line of temperatures under the map. */
function paintTemps(cv, temps, units) {
    cv.clear(COL.clear);
    const parts = [];
    const add = (n, v) => { if (typeof v === 'number' && isFinite(v)) parts.push(n + ' ' + (units === 'F' ? Math.round(v * 9 / 5 + 32) : Math.round(v * 10) / 10) + '°'); };
    add('Olie', temps.oil); add('Water', temps.coolant); add('Accu', temps.batt); add('Buiten', temps.outside);
    if (!parts.length) return false;
    const s = parts.join('    ');
    cv.text(s, cv.w / 2, 40, fit(cv, s, cv.w - 10, 28, BOLD), COL.muted, { font: 'bold', align: 'center', literal: true });
    return true;
}

module.exports = { KEEP_Y, HOLE, RING, LAYERS, COL, layout, mapRect, punch, paintBackground, ringTargets, ringUniforms, RingAnimator, RING_FS, RingPainter, RingMotion, NUMBER, numberFont, numberAnchor, paintNumber, paintSpeed, paintRight, paintTurn, paintAlert, paintTemps };
