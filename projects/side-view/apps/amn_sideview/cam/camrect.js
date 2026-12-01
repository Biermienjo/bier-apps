'use strict';
/**
 * camrect.js - where the camera is drawn on the cluster (the whole 1920 x 720 panel): a size, a shape and a move
 * from the default place over the middle of the map. Pure. Node 8.
 * The size is saved as the width of the whole 8:3 picture; the height follows it. 0.9.0: a squarer shape keeps that
 * height and is narrower, and the tool shows the left or right part of the picture in it (the blind spot), unstretched.
 */
const PANEL_W = 1920, PANEL_H = 720;
const CX = 960, CY = 300;                         // the default centre
const MIN_W = 480, MAX_W = 1440, W_STEP = 32;     // steps of 32 keep width and height whole multiples of 4
const DEF_W = 672;                                // 0.8.0: leaves Bier Cockpit's speed (to x 608) free beside the frame
const MOVE = 10;                                  // px per arrow press
const PAD = 10, BAR = 44;                         // the frame around the camera (camframe.js): its edge and bottom bar

const num = (v, d) => (isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const width = (w) => clamp(MIN_W + Math.round((num(w, DEF_W) - MIN_W) / W_STEP) * W_STEP, MIN_W, MAX_W);

// width : height of each shape
const SHAPES = { wide: 8 / 3, '16:9': 16 / 9, '4:3': 4 / 3, square: 1 };
const shapeOf = (s) => (Object.prototype.hasOwnProperty.call(SHAPES, s) ? s : 'wide');

/** The camera's { x, y, w, h } on the panel, its frame always inside it. */
function rect(w, dx, dy, shape) {
    const base = width(w), ch = base * 3 / 8, s = shapeOf(shape);
    const cw = s === 'wide' ? base : 4 * Math.round(ch * SHAPES[s] / 4);
    return { x: clamp(CX - cw / 2 + Math.round(num(dx, 0)), PAD, PANEL_W - cw - PAD), y: clamp(CY - ch / 2 + Math.round(num(dy, 0)), PAD, PANEL_H - ch - BAR), w: cw, h: ch };
}
/** The move after one arrow press (sx, sy: -1, 0, 1), stopped at the panel's edges so a press back moves at once. */
function move(w, dx, dy, sx, sy, shape) {
    const r = rect(w, num(dx, 0) + sx * MOVE, num(dy, 0) + sy * MOVE, shape);
    return { dx: r.x - (CX - r.w / 2), dy: r.y - (CY - r.h / 2) };
}
/** A slider position 0..1 -> a width. */
const widthAt = (f) => width(MIN_W + clamp(f, 0, 1) * (MAX_W - MIN_W));
const fraction = (w) => (width(w) - MIN_W) / (MAX_W - MIN_W);
const text = (r) => r.x + ',' + r.y + ',' + r.w + ',' + r.h;

module.exports = { SHAPES, shapeOf, PAD, BAR, rect, move, width, widthAt, fraction, text, DEF_W, MIN_W, MAX_W, W_STEP, MOVE, PANEL_W, PANEL_H };
