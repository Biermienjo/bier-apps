'use strict';
/**
 * camrect.js - where the camera is drawn on the cluster (the whole 1920 x 720 panel): a width (the height follows
 * the camera's 8:3 shape) and a move from the default place over the middle of the map. Pure. Node 8.
 */
const PANEL_W = 1920, PANEL_H = 720;
const CX = 960, CY = 300;                         // the default centre
const MIN_W = 480, MAX_W = 1440, W_STEP = 32;     // steps of 32 keep width and height whole multiples of 4
const DEF_W = 672;                                // 0.8.0: leaves Bier Cockpit's speed (to x 608) free beside the frame
const MOVE = 10;                                  // px per arrow press
const PAD = 14, BAR = 56;                         // the frame around the camera (camframe.js): its edge and bottom bar

const num = (v, d) => (isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const width = (w) => clamp(MIN_W + Math.round((num(w, DEF_W) - MIN_W) / W_STEP) * W_STEP, MIN_W, MAX_W);

/** The camera's { x, y, w, h } on the panel, its frame always inside it. */
function rect(w, dx, dy) {
    const cw = width(w), ch = cw * 3 / 8;
    return { x: clamp(CX - cw / 2 + Math.round(num(dx, 0)), PAD, PANEL_W - cw - PAD), y: clamp(CY - ch / 2 + Math.round(num(dy, 0)), PAD, PANEL_H - ch - BAR), w: cw, h: ch };
}
/** The move after one arrow press (sx, sy: -1, 0, 1), stopped at the panel's edges so a press back moves at once. */
function move(w, dx, dy, sx, sy) {
    const r = rect(w, num(dx, 0) + sx * MOVE, num(dy, 0) + sy * MOVE);
    return { dx: r.x - (CX - r.w / 2), dy: r.y - (CY - r.h / 2) };
}
/** A slider position 0..1 -> a width. */
const widthAt = (f) => width(MIN_W + clamp(f, 0, 1) * (MAX_W - MIN_W));
const fraction = (w) => (width(w) - MIN_W) / (MAX_W - MIN_W);
const text = (r) => r.x + ',' + r.y + ',' + r.w + ',' + r.h;

module.exports = { PAD, BAR, rect, move, width, widthAt, fraction, text, DEF_W, MIN_W, MAX_W, W_STEP, MOVE, PANEL_W, PANEL_H };
