'use strict';
/**
 * bierui.js - the Bier apps' full-screen look, taken from Bier View's screen: a rail of pages on the left with the
 * three stripes, pill switches along the top, dark cards, round steppers, and status chips along the bottom.
 * Drawn on the kit's page (1600 x 520 logical) with fullscreen.js's touch targets; every target has a stable key,
 * so the controller's focus stays on the last control. Node 8.
 */
const FS = require('./fullscreen');

const C = {
    bg: '#000000', card: '#1c1c1e', pill: '#26262a', rail: '#161618', line: '#2c2c30', track: '#3a3a3e',
    text: '#ffffff', dim: '#98989f', faint: '#636366', accent: '#2f7df6', accentDim: '#0f2340',
    mLight: '#5fb4ff', mDark: '#1c69d4', mRed: '#e2001a', green: '#30d158', amber: '#ff9f0a', red: '#ff453a', grey: '#636366',
};
const B = { font: 'bold', literal: true }, M = { font: 'label', literal: true };
const opts = (a, b) => Object.assign({}, a, b);

function fit(cv, s, size, w, o) {
    s = String(s === undefined || s === null ? '' : s);
    if (cv.textWidth(s, size, o) <= w) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cv.textWidth(s.slice(0, mid) + '...', size, o) <= w) lo = mid; else hi = mid - 1; }
    return s.slice(0, lo) + '...';
}
function text(cv, s, x, y, size, color, more) { cv.text(String(s), x, y, size, color || C.text, opts(more && more.bold ? B : M, more)); }
function tap(cv, key, x, y, w, h, fn, r) { FS.button(cv, key, x, y, w, h, fn, { r: r === undefined ? 16 : r, slop: 4 }); }

function stripes(cv, x, y) {
    [C.mLight, C.mDark, C.mRed].forEach((c, k) => cv.quad([[x + k * 15 + 5, y], [x + k * 15 + 14, y], [x + k * 15 + 9, y + 14], [x + k * 15, y + 14]], c));
}
/** The page rail. items: [[id, label, drawIcon(cv, cx, cy, color)]]. Returns the x where the page starts. */
function rail(cv, area, items, page, select, height) {
    const x = area.x, w = 108, step = height || 96;
    cv.roundRect(x, area.y, w, area.h, 28, C.rail);
    items.forEach((it, i) => {
        const cy = area.y + (height ? 8 : 24) + i * step + step / 2, on = page === it[0];
        if (on) cv.roundRect(x + 8, cy - step / 2 + 6, w - 16, step - 12, 20, C.accentDim);
        const color = on ? C.accent : '#e8e8ec';
        it[2](cv, x + w / 2, cy - 12, color);
        text(cv, it[1], x + w / 2, cy + 26, 15, color, { align: 'center', bold: on });
        tap(cv, 'rail_' + it[0], x + 6, cy - step / 2 + 4, w - 12, step - 8, () => select(it[0]), 20);
    });
    stripes(cv, x + w / 2 - 21, area.y + area.h - 34);
    return x + 128;
}
/** A pill with a switch; returns its width. */
function toggle(cv, key, x, y, label, on, fn) {
    const h = 52, w = cv.textWidth(label, 20, B) + 96;
    cv.roundRect(x, y, w, h, h / 2, on ? C.accentDim : C.pill);
    text(cv, label, x + 24, y + h / 2 + 7, 20, on ? C.text : C.dim, { bold: true });
    const sx = x + w - 62, sy = y + h / 2 - 13;
    cv.roundRect(sx, sy, 46, 26, 13, on ? C.accent : C.track);
    cv.circle(on ? sx + 33 : sx + 13, sy + 13, 10, C.text);
    tap(cv, key, x, y, w, h, fn, h / 2);
    return w;
}
function card(cv, x, y, w, h) { cv.roundRect(x, y, w, h, 24, C.card); }
function button(cv, key, x, y, w, h, label, fn, on) {
    cv.roundRect(x, y, w, h, h / 2, on ? C.accent : C.pill);
    text(cv, fit(cv, label, 19, w - 20, B), x + w / 2, y + h / 2 + 7, 19, C.text, { align: 'center', bold: true });
    tap(cv, key, x, y, w, h, fn, h / 2);
}
/** minus [ value ] plus, w wide, 56 high. */
function stepper(cv, key, x, y, w, value, minus, plus) {
    button(cv, key + '_minus', x, y, 72, 56, '-', minus);
    button(cv, key + '_plus', x + w - 72, y, 72, 56, '+', plus);
    text(cv, value, x + w / 2, y + 38, 30, C.text, { align: 'center', bold: true });
}
/** One of a few: options [[value, label]]. */
function choice(cv, key, x, y, w, options, current, pick) {
    const gap = 10, each = (w - gap * (options.length - 1)) / options.length;
    options.forEach((o, i) => button(cv, key + '_' + o[0], x + i * (each + gap), y, each, 52, o[1], () => pick(o[0]), current === o[0]));
}
/** The status row along the bottom: [[label, dotColor, value]]. */
function chips(cv, x, y, right, items) {
    const gap = 12, h = 46, w = (right - x - gap * (items.length - 1)) / items.length;
    items.forEach((it, k) => {
        const cx = x + k * (w + gap);
        cv.roundRect(cx, y, w, h, h / 2, C.card);
        cv.circle(cx + 24, y + h / 2, 6, it[1]);
        text(cv, it[0], cx + 40, y + h / 2 + 6, 15, C.dim, { bold: true });
        const lw = cv.textWidth(it[0], 15, B);
        text(cv, fit(cv, it[2], 17, w - 60 - lw, M), cx + 50 + lw, y + h / 2 + 6, 17);
    });
}
module.exports = { C, B, M, fit, text, tap, rail, toggle, card, button, stepper, choice, chips, stripes, area: FS.area };
