'use strict';
/**
 * limit_card.js - the speed limit read from Waze with the car's own speed beside it, red above the limit
 * (0.5.0, Biermienjo/bier-apps). The speed is the signal Bier Cockpit shows, without any offset. 0.5.1: the speed
 * stays without a limit (an empty sign), so the card can be the car's speed on a screen. Node 8.
 */
const { ScaledCanvas } = require('./kit/canvas');

const SPEED_FACTOR = 0.015625, SPEED_INVALID = 65535;
const CARD = { w: 150, h: 56, radius: 14, sign: 54 };
// 0.7.3: the cluster's card stands upright: your speed on top, Waze's limit under it
const CARD_V = { w: 100, h: 150, radius: 16 };
const SCALE = 2;                       // 300 x 112 pixels: this card changes often, and pixel memory is every app's
const GRAPHITE = [28, 28, 30, 235], SOLID = [28, 28, 30, 255], EMPTY = [96, 99, 106, 255], RED = [226, 0, 26, 255], WHITE = [255, 255, 255, 255];

/** The Vehicle2 statusCarSpeed2 field in km/h, or null. */
function speedKmh(data) {
    let raw = data && data.speedVehicleCentreOfGravity;
    if (raw && typeof raw === 'object') raw = raw.value;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    return isFinite(n) && n >= 0 && n < SPEED_INVALID ? n * SPEED_FACTOR : null;
}

/** What the card shows. Rounded as Bier Cockpit rounds; over: the shown speed above the limit. */
function limitValue(limit, speed) {
    const shown = typeof speed === 'number' && isFinite(speed) ? (speed < 0.8 ? 0 : Math.round(speed)) : null;
    return { kmh: limit, speed: shown, over: shown !== null && limit !== null && shown > limit };
}

/**
 * 0.8.4: the sign alone, large, on nothing (Nathan: BMW's own speed and cruise on the cluster, only Waze's limit from
 * us). value.signOnly; no limit read: nothing is drawn at all (the caller then shows no card).
 */
function drawSign(cv, part, value) {
    const cx = part.w / 2, cy = part.h / 2, r = Math.min(part.w, part.h) / 2 - 4;
    const style = { align: 'center', font: 'bold', literal: true };
    if (value.kmh === null) return;
    cv.arc(cx, cy, 0, r + 2, 0, 360, [12, 12, 14, 160]);      // a thin dark edge, so the rim stands out on any background
    cv.arc(cx, cy, 0, r, 0, 360, RED);
    cv.arc(cx, cy, 0, r * 0.78, 0, 360, WHITE);
    const digits = String(value.kmh), size = digits.length > 2 ? r * 0.62 : r * 0.82;
    cv.text(digits, cx, cy + size * 0.36, size, [17, 17, 17, 255], style);
}

/** The upright card: the speed above the sign, centred. */
function drawUpright(cv, part, value) {
    if (value.signOnly) { drawSign(cv, part, value); return; }
    const { w, h } = part, cx = w / 2, style = { align: 'center', font: 'bold', literal: true };
    cv.roundRect(1, 1, w - 2, h - 2, CARD_V.radius, SOLID);     // 0.7.4: not see-through: BMW's own speed digits showed behind it
    const color = value.over ? RED : WHITE, speed = value.speed === null ? '--' : String(value.speed);
    cv.text(speed, cx, 54, speed.length > 2 ? 38 : 44, color, style);
    cv.text(value.demo ? 'demo km/u' : 'km/u', cx, 72, 12, value.over ? RED : [160, 163, 170, 255], style);
    const cy = 111, r = 29;
    if (value.kmh === null) {
        cv.arc(cx, cy, r * 0.76, r, 0, 360, EMPTY);
    } else {
        cv.arc(cx, cy, 0, r, 0, 360, RED);
        cv.arc(cx, cy, 0, r * 0.76, 0, 360, WHITE);
        const digits = String(value.kmh), size = digits.length > 2 ? 19 : 25;
        cv.text(digits, cx, cy + size * 0.36, size, [17, 17, 17, 255], style);
    }
}

/** RGBA pixels, (part.w x SCALE) by (part.h x SCALE). part.vertical: the upright card of the cluster. */
function drawLimit(part, value) {
    const cv = new ScaledCanvas(part.w, part.h, SCALE);
    cv.clear();
    // Bier Waze 0.1.1: the sign alone on every card shape (0.1.0 drew the wide card with its speed box instead)
    if (value.signOnly) {
        drawSign(cv, part, value);
        const only = cv.canvas.d;
        return Buffer.from(only.buffer, only.byteOffset, only.byteLength);
    }
    if (part.vertical) {
        drawUpright(cv, part, value);
        const px = cv.canvas.d;
        return Buffer.from(px.buffer, px.byteOffset, px.byteLength);
    }
    const { w, h } = part, mid = h / 2, cx = CARD.sign / 2 + 1, r = CARD.sign / 2 - 3;
    const style = { align: 'center', font: 'bold', literal: true };
    cv.roundRect(1, 1, w - 2, h - 2, CARD.radius, GRAPHITE);
    if (value.kmh === null) {                                    // no limit read: an empty grey ring
        cv.arc(cx, mid, r * 0.76, r, 0, 360, EMPTY);
    } else {
        cv.arc(cx, mid, 0, r, 0, 360, RED);                      // the sign: a red rim round a white disc
        cv.arc(cx, mid, 0, r * 0.76, 0, 360, WHITE);
        const digits = String(value.kmh), size = digits.length > 2 ? 18 : 23;
        cv.text(digits, cx, mid + size * 0.36, size, [17, 17, 17, 255], style);
    }
    const room = (CARD.sign + w) / 2 + 1;
    const color = value.over ? RED : WHITE;
    cv.text(value.speed === null ? '--' : String(value.speed), room, mid + 7, 34, color, style);
    cv.text(value.demo ? 'demo km/u' : 'km/u', room, h - 7, 11, value.over ? RED : [160, 163, 170, 255], style);
    const pixels = cv.canvas.d;
    return Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
}

module.exports = { speedKmh, limitValue, drawLimit, CARD, CARD_V, SCALE };
