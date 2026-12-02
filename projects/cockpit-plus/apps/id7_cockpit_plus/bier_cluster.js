'use strict';
/**
 * bier_cluster.js - Bier Cluster: an own design over the whole 1920 x 720 cluster (Bier Cockpit 0.15.0, "Platinum" 0.16.0).
 *
 * 0.16.0, Nathan's choice (2 Dec 2026): classic and luxurious, silver. Two round dials with fine scales and a needle: speed
 * on the left (the speed itself large in the middle, Waze's limit and the temperatures under it), on the right the revs
 * while the engine runs and Power % (CHARGE zone, eDRIVE) while the car is electric, with petrol and battery bars. The
 * CarPlay map sits in a window between them (a see-through hole in the background layer: the map is drawn under every
 * layer of this app), one bar above it with the next turn and the arrival, the music card with the album art under it.
 * BMW's bottom strip (y >= 660: gear, range, warning lights) is never covered.
 *
 * The visible shape of Nathan's display (his photos): the top corners are cut, from (0,150) to (318,12) on the left and
 * from (1593,25) to (1920,215) on the right; nothing that matters is drawn there.
 *
 * Only drawing lives here: overlay_renderer.js owns the layers, the uploads and the needle animations. Colours are RGBA.
 */

const KEEP_Y = 660;                              // BMW's own bottom strip starts here
const HOLE = { x: 650, y: 120, w: 640, h: 380, r: 26, outset: 14 };     // the map window
const DIAL = { r: 262, a0: 240, sweep: 240, needleIn: 150, needleOut: 250 };
const LEFT = { cx: 335, cy: 352 }, RIGHT = { cx: 1578, cy: 356 };
const SPEED_MAX = 240, RPM_MAX = 7000;
const FACE = 540;                                // a dial's own layer: FACE x FACE round its centre
// 0.16.1: stored smaller than shown (the renderer scales them up): the background at a third, the faces at two thirds.
// cluster-render's 16 MB of pixel memory is shared with the map, Bier Route and Bier View's camera (refused when full),
// and every pixel sent shares the upload budget with the map: 9.6 MB became about 6 MB.
const FACE_STORE = 360;
const LAYERS = {
    bg: { x: 0, y: 0, w: 1920, h: 720, iw: 640, ih: 240 },
    faceL: { x: LEFT.cx - FACE / 2, y: LEFT.cy - FACE / 2, w: FACE, h: FACE, iw: FACE_STORE, ih: FACE_STORE },
    // the right dial's two scales are two layers, one shown: switching between revs and power sends no pixels
    faceR: { x: RIGHT.cx - FACE / 2, y: RIGHT.cy - FACE / 2, w: FACE, h: FACE, iw: FACE_STORE, ih: FACE_STORE },
    faceP: { x: RIGHT.cx - FACE / 2, y: RIGHT.cy - FACE / 2, w: FACE, h: FACE, iw: FACE_STORE, ih: FACE_STORE },
    needleL: { x: LEFT.cx - 12, y: LEFT.cy - DIAL.needleOut, w: 24, h: DIAL.needleOut },
    needleR: { x: RIGHT.cx - 12, y: RIGHT.cy - DIAL.needleOut, w: 24, h: DIAL.needleOut },
    infoL: { x: LEFT.cx - 150, y: LEFT.cy + 66, w: 300, h: 150 },
    infoR: { x: RIGHT.cx - 150, y: RIGHT.cy - 64, w: 300, h: 300 },
    num: { x: LEFT.cx - 170, y: LEFT.cy - 112, w: 340, h: 180 },
    top: { x: HOLE.x, y: 30, w: HOLE.w, h: 78 },
    music: { x: HOLE.x, y: 514, w: HOLE.w, h: 136 },
    alert: { x: HOLE.x + (HOLE.w - 330) / 2, y: HOLE.y + HOLE.h - 66, w: 330, h: 56 },
};
const COL = {
    bg0: [14, 15, 17, 255], bg1: [4, 4, 5, 255], face0: [20, 21, 24, 255], face1: [7, 7, 8, 255],
    bezel: [[110, 114, 120, 255], [222, 226, 232, 255], [86, 90, 96, 255]],
    tick: [236, 238, 242, 255], text: [236, 238, 242, 255], muted: [140, 146, 156, 255], line: [80, 84, 92, 255],
    card: [18, 19, 22, 245], accent: [230, 120, 50, 255], needle: [255, 92, 36, 255], red: [255, 80, 60, 255],
    redZone: [200, 40, 30, 220], green: [80, 200, 120, 255], greenZone: [60, 190, 100, 200], amber: [255, 176, 40, 255],
    sign: [246, 246, 246, 255], signRim: [226, 0, 26, 255], ink: [16, 16, 16, 255], clear: [0, 0, 0, 0],
};
const BOLD = { font: 'bold', literal: true };
const LABEL = { font: 'label', literal: true };
const LIGHT = { font: 'light', literal: true };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const withA = (c, a) => [c[0], c[1], c[2], a];
const rad = (d) => d * Math.PI / 180;
const isNum = (v) => typeof v === 'number' && isFinite(v);

/** Layer rectangles (the half-size background is stored at 960 x 360, shown at 1920 x 720). */
function layout(keepStrip) {
    const l = {};
    Object.keys(LAYERS).forEach((k) => { l[k] = Object.assign({}, LAYERS[k]); });
    if (keepStrip !== false) { l.bg.h = KEEP_Y; l.bg.ih = KEEP_Y / 3; }
    return l;
}

/** Where the hosted map goes: a little larger than the hole. The map is drawn under the background, so the background
 * hides what sticks out, and no edge of BMW's own map shows between the map and the window's rim. */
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

/** The static background: gradient, both dials' shadow, silver bezel and face, the map window's rim, the hole. */
function paintBackground(cv, keepStrip) {
    const k = cv.w / 1920, bottom = keepStrip === false ? 720 : KEEP_Y;
    cv.clear(COL.clear);
    cv.gradientRect(0, 0, cv.w, bottom * k, [[0, COL.bg0], [1, COL.bg1]]);
    [LEFT, RIGHT].forEach((c) => {
        const x = c.cx * k, y = c.cy * k, r = DIAL.r * k;
        cv.arc(x, y, r, r + 18 * k, 0, 360, [0, 0, 0, 120]);
        cv.arc(x, y, r - 2 * k, r + 8 * k, 0, 360, COL.bezel[1], { ramp: [COL.bezel[0], COL.bezel[1], COL.bezel[2], COL.bezel[1], COL.bezel[0]], rampFrom: 0, rampTo: 360 });
        cv.arc(x, y, 0, r - 2 * k, 0, 360, COL.face1);
        cv.arc(x, y, 0, r - 40 * k, 0, 360, COL.face0);
    });
    // a thin silver rim round the map window
    cv.strokeRoundRect((HOLE.x - 3) * k, (HOLE.y - 3) * k, (HOLE.w + 6) * k, (HOLE.h + 6) * k, (HOLE.r + 3) * k, 3 * k, withA(COL.bezel[1], 200));
    punch(cv, k, HOLE.x, HOLE.y, HOLE.w, HOLE.h, HOLE.r);
    return cv;
}

/** The right dial's scale: 'rpm' (0-7 x1000, red from the redline) or 'power' (CHARGE zone, then 0-100 %). */
function rightScale(mode, redlineRpm) {
    if (mode === 'power') return { labels: ['CHG', '0', '25', '50', '75', '100'], sub: 'POWER %', zone: { from: 0, to: 0.2, col: COL.greenZone } };
    const red = clamp((redlineRpm || 6500) / RPM_MAX, 0.5, 1);
    return { labels: ['0', '1', '2', '3', '4', '5', '6', '7'], sub: 'x1000 rpm', zone: red < 1 ? { from: red, to: 1, col: COL.redZone } : null };
}

/** A dial's face in its own layer (drawn at the layer's stored size, k = stored / shown): scale line, zone, ticks,
 * numbers and its unit. */
function paintFace(cv, labels, sub, zone) {
    cv.clear(COL.clear);
    const k = cv.w / FACE, c = cv.w / 2, { a0, sweep } = DIAL, r = DIAL.r * k;
    cv.arc(c, c, r - 46 * k, r - 44 * k, a0, a0 + sweep, COL.line);
    if (zone) cv.arc(c, c, r - 30 * k, r - 14 * k, a0 + sweep * zone.from, a0 + sweep * zone.to, zone.col);
    const n = (labels.length - 1) * 5;
    for (let i = 0; i <= n; i++) {
        const a = rad(a0 + sweep * i / n), major = i % 5 === 0, r1 = r - 14 * k, r0 = r1 - (major ? 26 : 12) * k;
        cv.line(c + Math.sin(a) * r1, c - Math.cos(a) * r1, c + Math.sin(a) * r0, c - Math.cos(a) * r0, (major ? 3.2 : 1.6) * k * 1.15, withA(COL.tick, major ? 255 : 150));
    }
    labels.forEach((t, i) => {
        const a = rad(a0 + sweep * i / (labels.length - 1)), rr = r - 72 * k;
        cv.text(t, c + Math.sin(a) * rr, c - Math.cos(a) * rr + 12 * k, Math.round(32 * k), withA(COL.text, 230), Object.assign({ align: 'center' }, LIGHT));
    });
    if (sub) cv.text(sub, c, c - 112 * k, Math.round(22 * k), COL.muted, Object.assign({ align: 'center' }, LABEL));
    return cv;
}

/** The needle, drawn once pointing up in its own layer; the renderer turns the layer about the dial's centre. */
function paintNeedle(cv) {
    cv.clear(COL.clear);
    const x = cv.w / 2, tip = 2, base = DIAL.needleOut - DIAL.needleIn;
    for (const [w, a] of [[16, 30], [10, 60], [5, 255]]) cv.line(x, tip, x, base, w, withA(COL.needle, a));
    return cv;
}

/** Where a needle points: degrees clockwise from 12 o'clock (240 = lower left, 480 = lower right). */
function needleAngle(frac) { return DIAL.a0 + DIAL.sweep * clamp(frac, 0, 1); }

/** The needles' places for these readings: [left, right] as fractions of the scale, and the right dial's mode. */
function needleFracs(st) {
    const speed = isNum(st.speed) ? st.speed : 0;
    const left = clamp(speed / SPEED_MAX, 0, 1);
    if (st.engineOn) return { left, right: clamp((st.rpm || 0) / RPM_MAX, 0, 1), mode: 'rpm' };
    const max = st.maxKw || 100, kw = isNum(st.hvKw) ? st.hvKw : 0;
    const right = kw >= 0 ? 0.2 + 0.8 * clamp(kw / max, 0, 1) : 0.2 - 0.2 * clamp(-kw / (max * 0.5), 0, 1);
    return { left, right, mode: 'power' };
}

/** A needle in pixels, for a service that cannot turn layers: drawn into a face layer at its angle. */
function paintNeedleOn(cv, frac) {
    const k = cv.w / FACE, c = cv.w / 2, a = rad(needleAngle(frac)), s = Math.sin(a), co = -Math.cos(a);
    const r0 = DIAL.needleIn * k, r1 = (DIAL.needleOut - 2) * k;
    for (const [w, al] of [[16, 30], [10, 60], [5, 255]]) cv.line(c + s * r0, c + co * r0, c + s * r1, c + co * r1, w * k, withA(COL.needle, al));
}

/**
 * Feeds a turning needle: each new reading becomes a short animation from where the renderer has it now to the reading,
 * so the cluster moves it on every frame it draws (cluster-render "Animations": nothing is sent per frame). The
 * renderer starts an animation when its message arrives, a little after it is sent, so a new one goes at most every
 * 0.7 of a glide (the last one has mostly played) and starts where the needle was LAG ms ago: it never steps forward.
 */
class GlideAnimator {
    /**
     * 0.16.6 (Nathan: the needles lagged behind the number): the glide lasts as long as the time between two readings
     * (measured, 40-120 ms) instead of a fixed 140 ms, a new reading goes out at once (at most every 30 ms), and it starts
     * where the needle was 10 ms ago. So the needle is at most one reading behind, and still moves without steps.
     */
    constructor(glideMs) {
        this.glideMs = glideMs || 80;
        this.gap = this.glideMs;
        this.spacing = 30;
        this.lag = 10;
        this.from = null; this.to = null; this.at = 0; this.lastNew = 0;
    }

    /** Where the renderer has it now. */
    now(t) {
        if (!this.to) return null;
        const f = clamp((t - this.at) / this.glideMs, 0, 1);
        return this.to.map((v, i) => this.from[i] + (v - this.from[i]) * f);
    }

    /** A new target: the keys to send ('0:v 80:v'), or null when it is (nearly) there or the last one is too new. */
    target(values, t) {
        if (this.to && values.every((v, i) => Math.abs(v - this.to[i]) < 0.05)) return null;
        if (this.to && t - this.at < this.spacing) return null;
        if (this.lastNew) this.gap = this.gap * 0.7 + clamp(t - this.lastNew, 20, 400) * 0.3;
        this.lastNew = t;
        const cur = this.now(t - this.lag) || values;
        this.glideMs = Math.round(clamp(this.gap, 40, 120));
        this.from = cur; this.to = values.slice(); this.at = t;
        const k = (v) => v.map((x) => Math.round(x * 100) / 100).join(',');
        return '0:' + k(cur) + ' ' + this.glideMs + ':' + k(values);
    }
}

/* ---- the speed number on the GPU ----
 * cluster-render draws text itself (a `font` from an r8 glyph atlas, a `text` layer whose string is set): a new speed is
 * a few bytes, no pixels. The atlas is drawn here with the same Canvas font as paintNumber, so both ways look the same.
 * The service takes an atlas up to 2048 x 2048 and a line up to 2048 px. */
const NUMBER = { size: 150, font: 'light', chars: '-0123456789', pad: 6 };
// 0.16.1: the right dial's value (revs or kW) as GPU text too: it changes several times a second
const VALUE = { size: 52, font: 'light', chars: '-0123456789', pad: 4 };
// 0.16.4: the turn's distance (it counts down several times a second) and the music's time as GPU text too
const DIST = { size: 40, font: 'bold', chars: '0123456789 ,.kmi-', pad: 4 };
const MTIME = { size: 20, font: 'label', chars: '0123456789:/ ', pad: 3 };
const DIST_X = 76;                         // in the top bar, where the distance starts
const ROAD_X = DIST_X + 150;               // the street after it at a fixed place (the distance may be GPU text)
const MUSIC_TRACK = { x: 12 + 104 + 18, y: 4 + 98, h: 6, right: 140 };   // in the music card: the progress track
/**
 * The GPU texts: spec, where (x as align says, baseline), align, width, colour (0..1). Panel pixels.
 */
function gpuTexts() {
    return {
        num: { spec: NUMBER, x: LEFT.cx, baseline: LEFT.cy + 52, align: 'center', w: LAYERS.num.w, max: 4 },
        val: { spec: VALUE, x: RIGHT.cx, baseline: RIGHT.cy + 42, align: 'center', w: 300, max: 5 },
        dist: { spec: DIST, x: LAYERS.top.x + DIST_X, baseline: LAYERS.top.y + 4 + 35 + 14, align: 'left', w: ROAD_X - DIST_X - 8, max: 8 },
        mtime: { spec: MTIME, x: LAYERS.music.x + LAYERS.music.w - 20, baseline: LAYERS.music.y + 4 + 106, align: 'right', w: 130, max: 14,
            color: [140 / 255, 146 / 255, 156 / 255, 1] },
    };
}

/** A glyph atlas for spec (NUMBER or VALUE): { w, h, pixels (r8), line, baselineY, glyphs } for cr.font(). */
function numberFont(Canvas, spec) {
    const sp = spec || NUMBER, { size, chars, pad } = sp, opts = { font: sp.font, literal: true };
    const probe = new Canvas(16, 16);
    const adv = Array.from(chars, (ch) => Math.max(1, Math.round(probe.textWidth(ch, size, opts))));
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
function numberAnchor() { return { x: LEFT.cx, baseline: LEFT.cy + 52 }; }

/** Where the right dial's value sits (baseline, centre), and its text: revs to 50, or kW without a sign. */
function valueAnchor() { return { x: RIGHT.cx, baseline: RIGHT.cy + 42 }; }
function valueText(st) {
    if (st.engineOn) return String(Math.round((st.rpm || 0) / 50) * 50);
    return isNum(st.hvKw) ? String(Math.abs(Math.round(st.hvKw))) : '--';
}

/** The big speed number as pixels (a service without text layers, or one that refused them). */
function paintNumber(cv, speed, over) {
    cv.clear(COL.clear);
    const a = numberAnchor();
    cv.text(speed === null ? '--' : String(speed), a.x - LAYERS.num.x, a.baseline - LAYERS.num.y, NUMBER.size, over ? COL.red : COL.text, Object.assign({ align: 'center' }, LIGHT));
}

function fit(cv, text, maxW, size, opts) {
    let s = size;
    while (s > 14 && cv.textWidth(text, s, opts) > maxW) s -= 2;
    return s;
}

/** A text that never leaves its box: smaller first (not under minSize), then cut with an ellipsis. */
function fitText(cv, text, x, y, maxW, size, col, opts, minSize) {
    let s = Math.max(minSize || 14, fit(cv, text, maxW, size, opts)), str = String(text);
    if (maxW <= 0) return;
    if (cv.textWidth(str, s, opts) > maxW) {
        while (str.length > 1 && cv.textWidth(str + '…', s, opts) > maxW) str = str.slice(0, -1);
        str += '…';
    }
    cv.text(str, x, y, s, col, opts);
}

function degrees(v, units) { return (units === 'F' ? Math.round(v * 9 / 5 + 32) : Math.round(v)) + '°'; }

/** Under the speed: the temperatures and Waze's limit sign. */
function paintInfoLeft(cv, st, units) {
    cv.clear(COL.clear);
    const c = cv.w / 2, parts = [];
    if (isNum(st.temps && st.temps.oil)) parts.push('Olie ' + degrees(st.temps.oil, units));
    if (isNum(st.temps && st.temps.coolant)) parts.push('Water ' + degrees(st.temps.coolant, units));
    if (parts.length) cv.text(parts.join('  '), c, 32, 22, COL.muted, Object.assign({ align: 'center' }, LABEL));
    const sy = LEFT.cy + 160 - LAYERS.infoL.y, r = 40, speed = isNum(st.speed) ? Math.round(st.speed) : null;
    const over = isNum(st.limit) && speed !== null && speed > st.limit;
    if (isNum(st.limit)) {
        if (over) cv.arc(c, sy, r, r + 8, 0, 360, withA(COL.red, 90));
        cv.circle(c, sy, r, COL.signRim);
        cv.circle(c, sy, r * 0.78, COL.sign);
        const s = String(st.limit);
        cv.text(s, c, sy + (s.length > 2 ? 12 : 15), s.length > 2 ? 34 : 42, COL.ink, Object.assign({ align: 'center' }, BOLD));
    } else {
        cv.arc(c, sy, r * 0.8, r, 0, 360, withA(COL.line, 255));
    }
    // 0.16.1: the cruise control's set speed, left of the sign: green while it regulates, grey on standby
    const cc = st.cruise;
    if (cc && isNum(cc.speed)) {
        const on = cc.active === true, col = on ? COL.green : COL.muted;
        cv.roundRect(2, sy - 30, 92, 60, 14, [24, 26, 30, 255]);
        cv.strokeRoundRect(2, sy - 30, 92, 60, 14, 2, col);
        cv.text('CRUISE', 48, sy - 10, 13, col, Object.assign({ align: 'center' }, BOLD));
        cv.text(String(Math.round(cc.speed)), 48, sy + 21, 28, on ? COL.text : COL.muted, Object.assign({ align: 'center' }, BOLD));
    }
}

/** The gear as BMW names it: D4, S4, M4, P, R, N (empty when unknown). */
function gearText(stage, program, gear) {
    if (stage === 'P' || stage === 'R' || stage === 'N') return stage;
    const g = isNum(gear) && gear >= 1 && gear <= 10 ? String(Math.round(gear)) : '';
    if (program === 'S' || program === 'M') return program + g;
    return stage === 'D' ? 'D' + g : '';
}

function bar(cv, x, y, w, frac, col, label, value) {
    cv.roundRect(x, y, w, 8, 4, COL.line);
    if (frac !== null) cv.roundRect(x, y, Math.max(8, w * clamp(frac, 0, 1)), 8, 4, col);
    cv.text(label, x, y - 12, 22, COL.muted, LABEL);
    cv.text(value, x + w, y - 12, 22, COL.text, Object.assign({ align: 'right' }, BOLD));
}

/** In the right dial: gear and revs, or eDRIVE / CHARGE and kW; under it petrol range and battery. */
function paintInfoRight(cv, st, valueOnGpu) {
    cv.clear(COL.clear);
    const c = cv.w / 2, oy = LAYERS.infoR.y, cy = RIGHT.cy - oy;
    if (st.engineOn) {
        const g = gearText(st.stage, st.program, st.gear);
        if (g) cv.text(g, c, cy - 10, 44, COL.accent, Object.assign({ align: 'center' }, BOLD));
    } else {
        const regen = isNum(st.hvKw) && st.hvKw < -0.3;
        cv.text(regen ? 'CHARGE' : 'eDRIVE', c, cy - 10, 30, regen ? COL.green : COL.accent, Object.assign({ align: 'center' }, BOLD));
    }
    // the value itself is GPU text where the service has it (valueOnGpu); its unit stays here
    if (!valueOnGpu) cv.text(valueText(st), c, cy + 42, VALUE.size, COL.text, Object.assign({ align: 'center' }, LIGHT));
    cv.text(st.engineOn ? 'rpm' : 'kW', c, cy + 72, 20, COL.muted, Object.assign({ align: 'center' }, LABEL));
    const bx = c - 110, bw = 220;
    bar(cv, bx, cy + 130, bw, isNum(st.rangeF) ? st.rangeF / 650 : null, COL.accent, 'Benzine', isNum(st.rangeF) ? Math.round(st.rangeF) + ' km' : '--');
    const accuLabel = isNum(st.rangeE) && st.rangeE > 0 ? 'Accu · ' + Math.round(st.rangeE) + ' km' : 'Accu';
    bar(cv, bx, cy + 192, bw, isNum(st.soc) ? st.soc / 100 : null, COL.green, accuLabel, isNum(st.soc) ? Math.round(st.soc) + ' %' : '--');
}

/** A turn icon: kinds as Bier Route's reader names them (left, right, straight, fork-left/right, roundabout, ...). */
function turnIcon(cv, turn, cx, cy, sc) {
    const fg = COL.text, dim = COL.muted, k = sc || 1, kind = turn.kind || 'other';
    const head = (x, y, dx, dy) => {
        const px = -dy, py = dx, L = 15 * k, W = 11 * k;
        cv.convex([[x + dx * L, y + dy * L], [x + px * W, y + py * W], [x - px * W, y - py * W]], fg);
    };
    const bend = (dir) => {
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
        // 0.16.1: the way round, as driven here (anticlockwise): in from below, round to the exit, out with an arrow.
        // Exit 1 right, 2 straight on, 3 left, 4 back; further exits past the back. No exit known: the ring alone.
        const oy = cy - 2 * k, R = 15 * k, w = 6 * k;
        cv.arc(cx, oy, R - w / 2, R + w / 2, 0, 360, dim);
        cv.polyline([[cx, cy + 30 * k], [cx, oy + R]], w, fg);
        const n = Number.isInteger(turn.exit) && turn.exit > 0 ? turn.exit : 0;
        if (n) {
            const at = n === 1 ? 90 : n === 2 ? 0 : n === 3 ? 270 : n === 4 ? 200 : 160;      // degrees, clockwise from up
            cv.arc(cx, oy, R - w / 2, R + w / 2, at, 180 + (at > 180 ? 360 : 0), fg);
            const ra = rad(at), ux = Math.sin(ra), uy = -Math.cos(ra);
            const x0 = cx + ux * R, y0 = oy + uy * R, x1 = cx + ux * (R + 12 * k), y1 = oy + uy * (R + 12 * k);
            cv.line(x0, y0, x1, y1, w, fg);
            head(x1, y1, ux, uy);
        }
    } else {
        cv.polyline([[cx, cy + 30 * k], [cx, cy - 16 * k]], 8 * k, fg);
        head(cx, cy - 16 * k, 0, -1);
    }
}

/**
 * The bar above the map: the next turn on the left (icon, distance, street), the arrival on the right (time, then what
 * is left). turn = { kind, exit, dist, road, guide } (guide: the renderer's own arrow); eta = { text, remain }.
 * Returns false (nothing to show) when there is neither.
 */
function paintTop(cv, turn, eta, drawArrow, distOnGpu) {
    cv.clear(COL.clear);
    const hasEta = Boolean(eta && (eta.text || eta.remain));
    if (!turn && !hasEta) return false;
    const w = cv.w, h = 70, y0 = 4, mid = y0 + h / 2;
    cv.roundRect(0, y0, w, h, h / 2, COL.card);
    cv.strokeRoundRect(0, y0, w, h, h / 2, 1.5, COL.line);
    // the arrival, right aligned
    let right = w - 26;
    if (hasEta) {
        const time = eta.text || '--:--';
        cv.text(time, right, mid + 14, 40, COL.text, Object.assign({ align: 'right' }, BOLD));
        right -= cv.textWidth(time, 40, BOLD) + 16;
        if (eta.remain) {
            const rw = Math.min(cv.textWidth(eta.remain, 20, LABEL), 150);
            fitText(cv, eta.remain, right - rw, mid + 12, rw, 20, COL.muted, LABEL, 16);
            right -= rw + 20;
        }
    }
    if (turn) {
        if (turn.guide && drawArrow) drawArrow(cv, turn.guide, 40, mid, 0.62, COL.text, withA(COL.muted, 225));
        else turnIcon(cv, turn, 40, mid + 2, turn.kind === 'roundabout' ? 1.05 : 0.85);
        const dist = turn.dist || '--';
        if (!distOnGpu) cv.text(dist, DIST_X, mid + 14, 40, COL.text, BOLD);
        // 0.16.5: no street name (Nathan does not need it); a roundabout still says which exit, in words
        const road = turn.kind === 'roundabout' && Number.isInteger(turn.exit) && turn.exit > 0 ? turn.exit + 'e afslag' : '';
        const rx = ROAD_X;
        if (road) fitText(cv, road, rx, mid + 11, right - rx, 26, COL.text, BOLD, 20);
    }
    return true;
}

/** The album art, scaled into a s x s square with round corners (area average: the cover is 176 px). */
function blitCover(cv, cover, x0, y0, s, r) {
    const n = cover.w, src = cover.d, scale = n / s, d = cv.d;
    for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
            const qx = Math.abs(x + 0.5 - s / 2) - (s / 2 - r), qy = Math.abs(y + 0.5 - s / 2) - (s / 2 - r);
            const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
            const cov = clamp(0.5 - dist, 0, 1);
            const px = x0 + x, py = y0 + y;
            if (cov <= 0 || px < 0 || py < 0 || px >= cv.w || py >= cv.h) continue;
            let rr = 0, gg = 0, bb = 0, cnt = 0;
            const sx0 = Math.floor(x * scale), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * scale));
            const sy0 = Math.floor(y * scale), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * scale));
            for (let sy = sy0; sy < sy1 && sy < n; sy++) for (let sx = sx0; sx < sx1 && sx < n; sx++) {
                const o = (sy * n + sx) * 4; rr += src[o]; gg += src[o + 1]; bb += src[o + 2]; cnt++;
            }
            if (!cnt) continue;
            const o = (py * cv.w + px) * 4, a = cov;
            d[o] = Math.round(d[o] * (1 - a) + rr / cnt * a);
            d[o + 1] = Math.round(d[o + 1] * (1 - a) + gg / cnt * a);
            d[o + 2] = Math.round(d[o + 2] * (1 - a) + bb / cnt * a);
            d[o + 3] = Math.max(d[o + 3], Math.round(255 * a));
        }
    }
}

function clock(sec) { const t = Math.max(0, Math.round(sec)); return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2); }

/** The music card under the map: album art, title, artist and album, progress, "Gepauzeerd" when paused. */
function paintMusic(cv, m, progressOnGpu) {
    cv.clear(COL.clear);
    const w = cv.w, h = cv.h - 8, y0 = 4;
    cv.roundRect(0, y0, w, h, 22, COL.card);
    cv.strokeRoundRect(0, y0, w, h, 22, 1.5, COL.line);
    const s = h - 24, ax = 12, ay = y0 + 12;
    if (m && m.cover && m.cover.d && m.cover.w === m.cover.h) blitCover(cv, m.cover, ax, ay, s, 12);
    else {
        cv.roundRect(ax, ay, s, s, 12, [44, 46, 52, 255]);
        // a note, drawn (the fonts have no music sign)
        const nx = ax + s / 2, ny = ay + s / 2;
        cv.circle(nx - 10, ny + 18, 12, COL.muted);
        cv.line(nx + 1, ny + 18, nx + 1, ny - 26, 5, COL.muted);
        cv.line(nx + 1, ny - 26, nx + 20, ny - 14, 5, COL.muted);
    }
    const tx = ax + s + 18, tw = w - tx - 20;
    const title = (m && m.title) || 'Geen muziek';
    fitText(cv, title, tx, y0 + 42, tw, 30, COL.text, BOLD, 20);
    const sub = [m && m.artist, m && m.album].filter(Boolean).join(' · ');
    if (sub) fitText(cv, sub, tx, y0 + 74, tw, 24, COL.muted, LABEL, 18);
    if (!m) return;
    const paused = m.playing === false;
    const total = isNum(m.totalSec) && m.totalSec > 0 ? m.totalSec : 0;
    // 0.16.4: a fixed track (the fill and the time may be GPU layers over it: nothing here changes every second)
    const bw = w - MUSIC_TRACK.right - MUSIC_TRACK.x;
    cv.roundRect(MUSIC_TRACK.x, MUSIC_TRACK.y, bw, MUSIC_TRACK.h, 3, COL.line);
    if (paused) cv.text('Gepauzeerd', w - 20, y0 + 106, 20, COL.amber, Object.assign({ align: 'right' }, BOLD));
    if (progressOnGpu) return;
    const f = musicProgress(m);
    if (!paused && total) cv.text(musicTime(m), w - 20, y0 + 106, 20, COL.muted, Object.assign({ align: 'right' }, LABEL));
    if (f > 0.01) cv.roundRect(MUSIC_TRACK.x, MUSIC_TRACK.y, Math.max(6, bw * f), MUSIC_TRACK.h, 3, paused ? COL.amber : COL.accent);
}

/** How far the song is (0..1), its time as shown, and where the progress fill sits on the panel for a fraction. */
function musicProgress(m) {
    const total = m && isNum(m.totalSec) && m.totalSec > 0 ? m.totalSec : 0;
    return total ? clamp((total - (m.remainSec || 0)) / total, 0, 1) : 0;
}
function musicTime(m) {
    const total = m && isNum(m.totalSec) && m.totalSec > 0 ? m.totalSec : 0;
    return m && m.playing !== false && total ? clock(total - (m.remainSec || 0)) + ' / ' + clock(total) : '';
}
function musicFillRect(f) {
    const bw = LAYERS.music.w - MUSIC_TRACK.right - MUSIC_TRACK.x;
    return { x: LAYERS.music.x + MUSIC_TRACK.x, y: LAYERS.music.y + MUSIC_TRACK.y, w: Math.max(0, Math.round(bw * f)), h: MUSIC_TRACK.h };
}

/** A Waze alert chip at the bottom of the map: warning triangle, kind and distance. */
function paintAlert(cv, alert) {
    cv.clear(COL.clear);
    if (!alert) return false;
    const w = cv.w, h = cv.h;
    cv.roundRect(0, 2, w, h - 4, (h - 4) / 2, [40, 30, 8, 240]);
    cv.strokeRoundRect(0, 2, w, h - 4, (h - 4) / 2, 1.5, COL.amber);
    cv.convex([[34, 12], [52, 42], [16, 42]], COL.amber);
    cv.text('!', 34, 40, 22, [40, 30, 8, 255], Object.assign({ align: 'center' }, BOLD));
    const label = (alert.label || 'Melding') + (alert.distance ? '  ' + alert.distance : '');
    cv.text(label, 66, 39, fit(cv, label, w - 66 - 20, 28, BOLD), COL.amber, BOLD);
    return true;
}

module.exports = {
    KEEP_Y, HOLE, DIAL, LEFT, RIGHT, SPEED_MAX, RPM_MAX, FACE, LAYERS, COL, NUMBER,
    layout, mapRect, punch, paintBackground, rightScale, paintFace, paintNeedle, needleAngle, needleFracs, paintNeedleOn,
    GlideAnimator, VALUE, DIST, MTIME, gpuTexts, musicProgress, musicTime, musicFillRect, numberFont, numberAnchor, valueAnchor, valueText, FACE_STORE, paintNumber, paintInfoLeft, gearText, paintInfoRight, turnIcon, paintTop,
    blitCover, paintMusic, paintAlert,
};
