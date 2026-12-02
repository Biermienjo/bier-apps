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
const HOLE = { x: 650, y: 120, w: 640, h: 380, r: 30, inset: 6 };       // the map window
const RING = { cx: 300, cy: 290, speedR: 225, outerR: 272, a0: 225, sweep: 270 };    // inside the 600 x 600 speed layer
const LAYERS = {
    bg: { x: 0, y: 0, w: 1920, h: 720, iw: 960, ih: 360 },
    speed: { x: 30, y: 70, w: 600, h: 590 },
    right: { x: 1440, y: 30, w: 450, h: 626 },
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

/** Where the hosted map goes: the hole, a little smaller so BMW's own cluster does not peek out at its corners. */
function mapRect() {
    return { x: HOLE.x + HOLE.inset, y: HOLE.y + HOLE.inset, w: HOLE.w - 2 * HOLE.inset, h: HOLE.h - 2 * HOLE.inset };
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

/** Speed ring, the speed, the limit sign, and the outer ring: RPM when the engine runs, Power % when electric. */
function paintSpeed(cv, st) {
    cv.clear(COL.clear);
    const { cx, cy, speedR, outerR, a0, sweep } = RING;
    const speed = st.speed === null || st.speed === undefined ? null : Math.round(st.speed);
    const over = st.limit !== null && st.limit !== undefined && speed !== null && speed > st.limit;
    const main = over ? COL.red : COL.accent;
    const frac = speed === null ? 0 : clamp(speed / 260, 0, 1);
    glowArc(cv, cx, cy, speedR, 22, a0, a0 + sweep * frac, main);
    const txt = speed === null ? '--' : String(speed);
    cv.text(txt, cx, cy + 76, 210, over ? COL.red : COL.text, { font: 'bold', align: 'center', literal: true });
    cv.text('km/u', cx, cy + 122, 38, COL.muted, { font: 'bold', align: 'center', literal: true });
    if (st.engineOn) {
        const f = clamp((st.rpm || 0) / (st.redlineRpm || 6500), 0, 1);
        glowArc(cv, cx, cy, outerR, 10, a0, a0 + sweep * f, f > 0.92 ? COL.red : COL.rpm);
        cv.text(Math.round((st.rpm || 0) / 10) * 10 + ' rpm', cx, cy + 166, 36, COL.rpm, { font: 'bold', align: 'center', literal: true });
    } else {
        const pct = clamp(Math.abs(st.hvKw || 0) / (st.maxKw || 100), 0, 1), regen = (st.hvKw || 0) < -0.3;
        const mid = a0 + sweep / 2, half = sweep / 2;
        glowArc(cv, cx, cy, outerR, 10, regen ? mid - half * pct : mid, regen ? mid : mid + half * pct, regen ? COL.green : COL.accent);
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

/** A small ring meter: value fraction, a big number and a label under it. */
function smallRing(cv, cx, cy, r, frac, col, value, label) {
    cv.arc(cx, cy, r - 5, r + 5, RING.a0, RING.a0 + RING.sweep, [255, 255, 255, 22], { round: true });
    if (frac !== null) glowArc(cv, cx, cy, r, 5, RING.a0, RING.a0 + RING.sweep * clamp(frac, 0, 1), col);
    cv.text(value, cx, cy + 12, 34, COL.text, { font: 'bold', align: 'center', literal: true });
    cv.text(label, cx, cy + r + 36, 24, COL.muted, { font: 'bold', align: 'center', literal: true });
}

/** The right column: arrival, the music card with the album art, accu and range. blit(cv, x, y, cover, radius) draws the art. */
function paintRight(cv, st, blit) {
    cv.clear(COL.clear);
    const w = cv.w, text = BOLD;
    // arrival
    cv.roundRect(0, 4, w, 72, 36, COL.card);
    cv.strokeRoundRect(0, 4, w, 72, 36, 1.5, withA(COL.accent, 190));
    if (st.eta && (st.eta.text || st.eta.remain)) {
        const main = st.eta.text || '--:--', rest = st.eta.remain || '';
        cv.text(main, 30, 56, 40, COL.text, text);
        if (rest) cv.text(rest, 30 + cv.textWidth(main, 40, text) + 24, 54, fit(cv, rest, w - 60 - cv.textWidth(main, 40, text) - 24, 30, text), COL.muted, text);
    } else {
        cv.text('Geen route', 30, 55, 32, COL.muted, text);
    }
    // music card
    const my = 104, mh = 330, m = st.media;
    cv.roundRect(0, my, w, mh, 30, COL.card);
    cv.strokeRoundRect(0, my, w, mh, 30, 1.5, withA(COL.accent, 190));
    const art = { x: 26, y: my + 26, s: 176 };
    if (m && m.cover && m.cover.d && blit) blit(cv, art.x, art.y, m.cover, 22);
    else {
        cv.roundRect(art.x, art.y, art.s, art.s, 22, [45, 125, 255, 255]);
        cv.arc(art.x + 88, art.y + 88, 0, 46, 0, 360, [255, 255, 255, 60]);
        cv.text('♪', art.x + 88, art.y + 120, 96, [255, 255, 255, 255], { font: 'bold', align: 'center', literal: true });
    }
    const tx = art.x + art.s + 24, tw = w - tx - 22;
    const title = (m && m.title) || 'Geen muziek', artist = (m && m.artist) || '', album = (m && m.album) || '';
    cv.text(title, tx, my + 78, fit(cv, title, tw, 34, text), COL.text, text);
    if (artist) cv.text(artist, tx, my + 122, fit(cv, artist, tw, 28, text), COL.muted, text);
    if (album) cv.text(album, tx, my + 160, fit(cv, album, tw, 24, text), withA(COL.muted, 200), text);
    const by = my + mh - 62, bw = w - 52, f = m && m.totalSec > 0 ? clamp((m.totalSec - (m.remainSec || 0)) / m.totalSec, 0, 1) : 0;
    cv.roundRect(26, by, bw, 10, 5, [255, 255, 255, 34]);
    if (f > 0.01) cv.roundRect(26, by, Math.max(10, bw * f), 10, 5, COL.accent);
    if (m && m.totalSec > 0) {
        const el = Math.max(0, Math.round(m.totalSec - (m.remainSec || 0)));
        cv.text(Math.floor(el / 60) + ':' + ('0' + (el % 60)).slice(-2), 26, by + 40, 24, COL.muted, text);
        const tt = Math.round(m.totalSec);
        cv.text(Math.floor(tt / 60) + ':' + ('0' + (tt % 60)).slice(-2), w - 26, by + 40, 24, COL.muted, { font: 'bold', align: 'right', literal: true });
    }
    // accu and range
    const cy = 538;
    smallRing(cv, 110, cy, 52, st.soc === null || st.soc === undefined ? null : st.soc / 100, COL.green, st.soc === null || st.soc === undefined ? '--' : Math.round(st.soc) + '%', st.rangeE ? 'Accu · ' + Math.round(st.rangeE) + ' km' : 'Accu');
    smallRing(cv, 340, cy, 52, st.rangeF === null || st.rangeF === undefined ? null : st.rangeF / 650, COL.amber, st.rangeF === null || st.rangeF === undefined ? '--' : String(Math.round(st.rangeF)), 'km benzine');
}

/** The turn pill above the map: arrow, distance, street. drawArrow(cv, guide, cx, cy, scale, fg, bg) is the renderer's own. */
function paintTurn(cv, guide, drawArrow) {
    cv.clear(COL.clear);
    if (!guide) return false;
    const w = cv.w, h = cv.h;
    cv.roundRect(0, 4, w, h - 8, (h - 8) / 2, COL.card);
    cv.strokeRoundRect(0, 4, w, h - 8, (h - 8) / 2, 1.5, withA(COL.accent, 220));
    if (drawArrow) drawArrow(cv, guide, 58, h / 2, 0.8, [244, 248, 255, 255], [108, 126, 150, 225]);
    const dist = (guide.dist ? String(guide.dist) : '--') + (guide.unit ? ' ' + guide.unit : '');
    cv.text(dist, 112, 52, 40, COL.text, BOLD);
    const road = (guide.road && String(guide.road).trim()) || '';
    if (road) cv.text(road, 112, 82, fit(cv, road, w - 112 - 24, 24, BOLD), COL.muted, BOLD);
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

module.exports = { KEEP_Y, HOLE, RING, LAYERS, COL, layout, mapRect, punch, paintBackground, paintSpeed, paintRight, paintTurn, paintAlert, paintTemps };
