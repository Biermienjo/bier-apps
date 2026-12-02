'use strict';
/**
 * seat_view.js - Bier Comfort's Move page (0.5.2): the seat seen from the side, facing forward to the left, with round
 * arrow buttons next to the part each one moves. Hold one to move that part; the part lights up while it moves.
 * Our own drawing (Nathan asked for a seat to look at instead of a list; IterioDev's Seats app is not used as a source).
 *
 * Everything is in a 760 x 266 box (the card left of the memories); x, y are added by the caller.
 */

// The parts, as polygons in the box (the seat faces left: forward is to the left)
const PARTS = {
    headrest: [[474, 46], [512, 54], [529, 26], [524, 13], [499, 7], [486, 13]],
    backrest: [[398, 196], [440, 204], [454, 192], [521, 74], [518, 60], [480, 50], [468, 58], [402, 180]],
    cushion: [[214, 172], [228, 158], [410, 152], [430, 158], [436, 196], [420, 205], [228, 208], [212, 196]],
};
const DX = 35;                   // the whole drawing, moved to the middle of the card
const RAIL = { x: 170, y: 226, w: 390, h: 8 };
const LEGS = [[255, 200], [385, 196]];

// The buttons: motor, direction (1 plus, 2 minus), where, the arrow drawn, and what the part is called
const BUTTONS = [
    { m: 0, dir: 1, cx: 70, cy: 230, glyph: 'left', name: 'Forward' },
    { m: 0, dir: 2, cx: 620, cy: 230, glyph: 'right', name: 'Back' },
    { m: 1, dir: 1, cx: 130, cy: 140, glyph: 'up', name: 'Seat up' },
    { m: 1, dir: 2, cx: 130, cy: 196, glyph: 'down', name: 'Seat down' },
    { m: 2, dir: 1, cx: 420, cy: 40, glyph: 'ccw', name: 'Backrest upright' },
    { m: 2, dir: 2, cx: 590, cy: 150, glyph: 'cw', name: 'Backrest back' },
    { m: 3, dir: 1, cx: 280, cy: 118, glyph: 'ccw', name: 'Seat tilt +' },
    { m: 3, dir: 2, cx: 340, cy: 118, glyph: 'cw', name: 'Seat tilt -' },
    { m: 4, dir: 1, cx: 596, cy: 30, glyph: 'up', name: 'Headrest up' },
    { m: 4, dir: 2, cx: 596, cy: 86, glyph: 'down', name: 'Headrest down' },
];
const R = 26;                    // button radius
const PART_OF = { 0: ['cushion', 'backrest', 'headrest'], 1: ['cushion'], 2: ['backrest', 'headrest'], 3: ['cushion'], 4: ['headrest'] };

const C = { seat: '#3a3d45', seatEdge: '#5a5f6b', rail: '#2c2f36', lit: '#2f7df6', litEdge: '#8fc0ff', button: '#26262a',
    buttonOn: '#2f7df6', glyph: '#ffffff', off: '#45454a', glyphOff: '#6e6e73' };

function shift(pts, x, y) { return pts.map((p) => [p[0] + x, p[1] + y]); }

/** An arrow inside a button: straight (left/right/up/down) or turning (ccw/cw, for a backrest or tilt). */
function glyph(cv, cx, cy, kind, color) {
    const head = (x, y, dx, dy) => {
        const px = -dy, py = dx;
        cv.quad([[x + dx * 9, y + dy * 9], [x + px * 8, y + py * 8], [x + px * 8, y + py * 8], [x - px * 8, y - py * 8]], color);
    };
    if (kind === 'left' || kind === 'right' || kind === 'up' || kind === 'down') {
        const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[kind];
        cv.line(cx - d[0] * 10, cy - d[1] * 10, cx + d[0] * 4, cy + d[1] * 4, 5, color);
        head(cx + d[0] * 4, cy + d[1] * 4, d[0], d[1]);
        return;
    }
    // a turn: an arc over the top (from 10 to 2 o'clock), its arrow at the end it turns to
    const cw = kind === 'cw', r = 11, oy = cy + 5;
    cv.arc(cx, oy, r - 2.5, r + 2.5, 300, 420, color);
    const end = (cw ? 60 : 300) * Math.PI / 180;
    const ex = cx + Math.sin(end) * r, ey = oy - Math.cos(end) * r;
    const tx = Math.cos(end) * (cw ? 1 : -1), ty = Math.sin(end) * (cw ? 1 : -1);
    head(ex, ey, tx, ty);
}

/**
 * Draws the seat and its buttons at (x, y). motors: [{ m, fitted, usable }] from the seat module; held: the button being
 * held ({ m, dir }) or null. Returns the buttons drawn: [{ x, y, w, h, m, dir, usable, name }] (their square around the
 * circle, for the touch).
 */
function drawSeat(cv, x0, y, motors, held) {
    const x = x0 + DX;
    const moving = held ? PART_OF[held.m] || [] : [];
    cv.roundRect(x + RAIL.x, y + RAIL.y, RAIL.w, RAIL.h, 4, C.rail);
    LEGS.forEach(([lx, ly]) => cv.roundRect(x + lx - 6, y + ly, 12, RAIL.y - ly + 2, 4, C.rail));
    ['backrest', 'cushion', 'headrest'].forEach((name) => {
        const lit = moving.indexOf(name) >= 0, pts = shift(PARTS[name], x, y);
        cv.fill(pts, lit ? C.lit : C.seat);
        cv.stroke(pts.concat([pts[0]]), 2, lit ? C.litEdge : C.seatEdge);
    });
    const drawn = [];
    BUTTONS.forEach((b) => {
        const mot = motors[b.m];
        if (!mot || (mot.fitted === false && !mot.usable)) return;          // not fitted: no button
        const on = !!(held && held.m === b.m && held.dir === b.dir), usable = !!mot.usable;
        const cx = x + b.cx, cy = y + b.cy;
        cv.circle(cx, cy, R, on ? C.buttonOn : usable ? C.button : C.off);
        if (!on) cv.arc(cx, cy, R - 1.5, R, 0, 360, usable ? C.seatEdge : C.off);
        glyph(cv, cx, cy, b.glyph, usable ? C.glyph : C.glyphOff);
        drawn.push({ x: cx - R, y: cy - R, w: 2 * R, h: 2 * R, m: b.m, dir: b.dir, usable, name: b.name });
    });
    return drawn;
}

module.exports = { drawSeat, BUTTONS, PARTS, R };
