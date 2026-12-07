'use strict';
/**
 * cards.js - Bier Waze's cards on the cluster and the HUD: the arrival pill, the turn card (Bier Route's drawing, from
 * metil31's Waze ETA iOS, MIT) and the limit sign (limit_card.js). Node 8.
 */
const { ScaledCanvas } = require('./kit/canvas');

const TEXTURE_SCALE = 3, GLASS_SCALE = 4;
const CARD_FILL = [52, 52, 52, 232];
const ETA_CARD = { margin: 7, top: 9, faceHeight: 34, radius: 11, shadowX: 1, shadowY: -1, spread: 6, shadowAlpha: 62 };
const TURN_CARD = { margin: 12, top: 11, faceHeight: 38, radius: 13, shadowX: 3, shadowY: -2, spread: 9, shadowAlpha: 52 };

function etaLabel(eta) { return [eta.arrival, eta.duration, eta.distance].filter(Boolean).join('  ·  '); }

function drawFork(cv, x, y, left) {
    const dir = left ? -1 : 1;
    cv.polyline([[x, y + 3], [x - 8 * dir, y - 5], [x - 8 * dir, y - 13]], 3, '#838a93');
    cv.polyline([[x, y + 13], [x, y + 3], [x + 9 * dir, y - 10]], 4, '#ffffff');
    cv.polyline([[x + 2 * dir, y - 9], [x + 10 * dir, y - 11], [x + 11 * dir, y - 3]], 3, '#ffffff');
}

function drawLanes(cv, lanes, cx, y, width) {
    const step = Math.min(16, width / lanes.length);
    const first = cx - step * (lanes.length - 1) / 2;
    lanes.forEach((lane, index) => {
        const x = first + step * index, stem = lane.active ? '#ffffff' : '#838a93';
        const split = lane.kind.startsWith('straight-');
        if (lane.kind === 'straight' || split) {
            cv.polyline([[x, y + 9], [x, y - 3], [x - 2.5, y]], 1.6, stem);
            cv.polyline([[x, y - 3], [x + 2.5, y]], 1.6, stem);
        }
        if (lane.kind !== 'straight') {
            const dir = lane.kind.endsWith('left') ? -1 : 1;
            const color = (split ? lane.branch : lane.active) ? '#ffffff' : '#838a93';
            const end = x + dir * Math.min(4, step * 0.34);
            cv.polyline([[x, y + 9], [x, y + 5], [end, y + 1]], 1.6, color);
            cv.polyline([[end - dir * 3, y + 1], [end, y + 1], [end, y + 4]], 1.6, color);
        }
    });
}

/**
 * A small arrow for the "then" row and the lanes: kind 'left' | 'right' | 'straight', centred on x, y. 0.4.0:
 * 'straight-left' | 'straight-right' too: one stem, a head on top and a branch to the side, each in its own colour
 * (color for the straight part, side for the branch; the lit one is drawn last, over the other).
 */
function smallArrow(cv, x, y, kind, color, s, side) {
    if (kind.startsWith('straight-')) {
        const d = kind === 'straight-left' ? -1 : 1, sideColor = side || color, x0 = x - 3 * d * s;
        const straight = () => {
            cv.polyline([[x0, y + 9 * s], [x0, y - 8 * s]], 3 * s, color);
            cv.polyline([[x0 - 4 * s, y - 4 * s], [x0, y - 9 * s], [x0 + 4 * s, y - 4 * s]], 3 * s, color);
        };
        const branch = () => {
            cv.polyline([[x0, y + 6 * s], [x0 + 3 * d * s, y + 2 * s], [x0 + 10 * d * s, y + 2 * s]], 3 * s, sideColor);
            cv.polyline([[x0 + 6 * d * s, y - 2 * s], [x0 + 10 * d * s, y + 2 * s], [x0 + 6 * d * s, y + 6 * s]], 3 * s, sideColor);
        };
        if (sideColor === '#ffffff' && color !== '#ffffff') { straight(); branch(); } else { branch(); straight(); }
        return;
    }
    if (kind === 'straight') {
        cv.polyline([[x, y + 8 * s], [x, y - 7 * s]], 3 * s, color);
        cv.polyline([[x - 5 * s, y - 2 * s], [x, y - 8 * s], [x + 5 * s, y - 2 * s]], 3 * s, color);
        return;
    }
    const d = kind === 'left' ? -1 : 1;
    cv.polyline([[x - 5 * d * s, y + 8 * s], [x - 5 * d * s, y - 1 * s], [x - 2 * d * s, y - 4 * s], [x + 6 * d * s, y - 4 * s]], 3 * s, color);
    cv.polyline([[x + 1 * d * s, y - 9 * s], [x + 6 * d * s, y - 4 * s], [x + 1 * d * s, y + 1 * s]], 3 * s, color);
}

/*
 * The turn card (0.3.0, Nathan): the arrow and distance, under them the lanes (the lane to take white) and under that
 * what comes next ("then" and its arrow). Only as tall as what Waze shows; the canvas is the part's size, the rest of
 * it see-through.
 */
function drawTurn(part, value) {
    const { w, h } = part;
    const cv = new ScaledCanvas(w, h, TEXTURE_SCALE);
    cv.clear();
    const lanes = value.lanes && value.lanes.length ? value.lanes : null;
    const height = 38 + (lanes ? 28 : 0) + (value.then ? 24 : 0);
    cv.roundRect(1, 1, w - 2, height, 12, [24, 27, 31, 225]);
    const style = { align: 'center', font: 'bold', literal: true };
    const text = (value.demo ? 'Demo ' : '') + value.distance;
    const size = Math.min(20, 20 * (w - 64) / Math.max(1, cv.textWidth(text, 20, style)));
    const tw = cv.textWidth(text, size, style), left = (w - (30 + tw)) / 2, iconX = left + 12, y = 20;
    if (value.kind.startsWith('fork-')) drawFork(cv, iconX, y, value.kind === 'fork-left');
    else if (value.kind === 'roundabout') {
        cv.arc(iconX, y, 8, 11, 0, 360, '#7a8188'); cv.arc(iconX, y, 7, 11, 20, 284, '#ffffff');
        cv.text(String(value.exit), iconX, y + 4, 12, '#ffffff', style);
    } else if (value.kind === 'left' || value.kind === 'right') smallArrow(cv, iconX, y, value.kind, '#ffffff', 1.3);
    else smallArrow(cv, iconX, y, 'straight', value.kind === 'straight' ? '#ffffff' : '#838a93', 1.3);
    cv.text(text, left + 30 + tw / 2, y + size * 0.36, size, '#ffffff', style);
    let at = 40;
    if (lanes) {
        const step = Math.min(30, (w - 16) / lanes.length), first = w / 2 - step * (lanes.length - 1) / 2;
        const colour = (on) => (on ? '#ffffff' : '#666c75');
        lanes.forEach((lane, i) => smallArrow(cv, first + step * i, at + 12, lane.kind, colour(lane.active), 1, colour(lane.branch)));
        at += 28;
    }
    if (value.then) {
        cv.polyline([[10, at], [w - 10, at]], 1, [90, 95, 104, 255]);
        cv.text('then', w / 2 - 16, at + 17, 13, '#aab0b8', style);
        smallArrow(cv, w / 2 + 16, at + 12, value.then, '#ffffff', 0.85);
    }
    const pixels = cv.canvas.d;
    return Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
}

function drawOverlay(part, value) {
    const { w, h } = part;
    const cv = new ScaledCanvas(w, h, TEXTURE_SCALE);
    cv.clear();
    const lanes = value.lanes;
    const turnLike = part.turn || part.alert;
    const text = turnLike ? (value.demo ? 'Demo ' : '') + value.distance : (value.demo ? 'Demo  ' : '') + etaLabel(value);
    const style = { align: 'center', font: 'bold', literal: true };
    const cluster = part.target === 'panel';
    const padding = cluster ? 14 : 9, margin = cluster ? TURN_CARD.margin : 1;
    const iconWidth = 28, leading = turnLike && value.kind !== 'lanes' ? iconWidth + (cluster ? 5 : 8) : 0;
    const maxTextWidth = w - 2 * (padding + margin) - leading;
    const baseSize = 18;
    const size = Math.min(baseSize, baseSize * maxTextWidth / Math.max(1, cv.textWidth(text, baseSize, style)));
    const bodyWidth = Math.min(maxTextWidth, Math.max(lanes ? lanes.length * 10 : 0, Math.ceil(cv.textWidth(text, size, style))));
    const cardWidth = 2 * padding + leading + bodyWidth;
    // Keep the layer and its anchor stable as the numbers change.
    const left = (w - cardWidth) / 2, y = cluster ? TURN_CARD.top + TURN_CARD.faceHeight / 2 : h / 2;
    const iconCenter = left + padding + iconWidth / 2;
    const textCenter = left + padding + leading + bodyWidth / 2;
    if (cluster) drawClusterCard(cv, left, cardWidth, h, TURN_CARD);
    else cv.roundRect(left, 1, cardWidth, h - 2, 7, [24, 27, 31, 207]);
    if (part.alert) {
        // 0.7.0: a speed camera (a small camera with its lens) or any other alert (a warning triangle), in amber
        if (value.kind === 'camera') {
            cv.roundRect(iconCenter - 11, y - 8, 22, 15, 3, '#ff9f0a');
            cv.circle(iconCenter, y - 1, 4, '#1c1c1e');
            cv.quad([[iconCenter - 4, y - 8], [iconCenter - 2, y - 12], [iconCenter + 2, y - 12], [iconCenter + 4, y - 8]], '#ff9f0a');
        } else {
            cv.polyline([[iconCenter - 11, y + 9], [iconCenter, y - 11], [iconCenter + 11, y + 9], [iconCenter - 11, y + 9]], 3, '#ff9f0a');
            cv.line(iconCenter, y - 3, iconCenter, y + 3, 3, '#ff9f0a');
            cv.circle(iconCenter, y + 6.5, 1.6, '#ff9f0a');
        }
    } else if (part.turn && value.kind.startsWith('fork-')) {
        drawFork(cv, iconCenter, y, value.kind === 'fork-left');
    } else if (part.turn && value.kind === 'roundabout') {
        const x = iconCenter;
        cv.arc(x, y, 10, 13, 0, 360, '#7a8188');
        cv.arc(x, y, 9, 13, 20, 284, '#ffffff');
        cv.polyline([[x - 10, y + 6], [x - 10, y + 15]], 4, '#ffffff');
        cv.text(String(value.exit), x, y + 5, 15, '#ffffff', { align: 'center', font: 'bold', literal: true });
    } else if (part.turn && (value.kind === 'straight' || value.kind === 'other')) {
        // 0.6.1: straight on (white), or an icon the reader does not know: the distance still shows, the arrow neutral
        const color = value.kind === 'straight' ? '#ffffff' : '#838a93', s = cluster ? 0.85 : 1;
        cv.polyline([[iconCenter, y + 14 * s], [iconCenter, y - 12 * s]], 4, color);
        cv.polyline([[iconCenter - 9 * s, y - 3 * s], [iconCenter, y - 13 * s], [iconCenter + 9 * s, y - 3 * s]], 4, color);
    } else if (part.turn && value.kind !== 'lanes') {
        const scale = cluster ? 0.85 : 1;
        const point = (x, dy) => [
            iconCenter + (value.kind === 'right' ? x - 12 : 12 - x) * scale,
            y + (dy - (cluster ? 12 : 13)) * scale,
        ];
        cv.polyline([point(0, 24), point(0, 15), point(3, 9), point(9, 5), point(23, 5)], 4, '#ffffff');
        cv.polyline([point(17, 0), point(23, 5), point(17, 10)], 4, '#ffffff');
    }
    cv.text(text, textCenter, lanes ? y - 2 : y + size * 0.34, size, '#ffffff', style);
    if (lanes) drawLanes(cv, lanes, textCenter, y + 6, bodyWidth);
    const pixels = cv.canvas.d;
    return Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
}

const isClusterEta = part => part.target === 'panel' && !part.turn && !part.limit && !part.alert;

function roundedDistance(dx, dy) {
    return dx > 0 && dy > 0 ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy);
}

function drawClusterCard(cv, x, width, height, card) {
    const { top, faceHeight, radius, shadowX, shadowY, spread, shadowAlpha } = card;
    const canvas = cv.canvas, scale = canvas.h / height;
    const first = Math.floor((x + shadowX - spread) * scale);
    const last = Math.ceil((x + width + shadowX + spread) * scale);
    for (let row = (top + shadowY - spread) * scale;
        row < (top + faceHeight + shadowY + spread) * scale; row++) {
        const y = (row + 0.5) / scale - top - faceHeight / 2;
        const dy = Math.abs(y) - faceHeight / 2 + radius;
        const sy = Math.abs(y - shadowY) - faceHeight / 2 + radius;
        for (let col = first; col < last; col++) {
            const vertexX = (col + 0.5) / scale - x - width / 2;
            const dx = Math.abs(vertexX) - width / 2 + radius;
            const faceDistance = roundedDistance(dx, dy) - radius;
            if (faceDistance < 0) continue;
            const sx = Math.abs(vertexX - shadowX) - width / 2 + radius;
            const shadowDistance = roundedDistance(sx, sy) - radius;
            const t = Math.max(0, Math.min(1, 1 - shadowDistance / spread));
            const edge = Math.min(1, faceDistance * scale);
            canvas.d[(row * canvas.w + col) * 4 + 3] = Math.round(shadowAlpha * edge * t * t * (3 - 2 * t));
        }
    }
    cv.roundRect(x, top, width, faceHeight, radius, CARD_FILL);
}

function glassFrame(part, value, previous) {
    const text = (value.demo ? 'Demo  ' : '') + etaLabel(value);
    const style = { align: 'center', font: 'bold', literal: true };
    const padding = 13, margin = ETA_CARD.margin, font = 18, height = part.h;
    const measure = new ScaledCanvas(1, 1, GLASS_SCALE);
    const natural = measure.textWidth(text, font, style), room = part.w - 2 * (padding + margin);
    const size = Math.min(font, font * room / Math.max(1, natural));
    const card = Math.min(part.w - 2 * margin, Math.ceil(measure.textWidth(text, size, style)) + 2 * padding);
    const width = Math.max(card + 2 * margin, previous || 0);
    const cv = new ScaledCanvas(width, height, GLASS_SCALE).clear();
    drawClusterCard(cv, (width - card) / 2, card, height, ETA_CARD);
    const baseline = ETA_CARD.top + ETA_CARD.faceHeight / 2 + size * 0.39;
    cv.text(text, width / 2, baseline + 0.7, size, [12, 12, 12, 143], style);
    cv.text(text, width / 2, baseline, size, '#ffffff', style);
    const pixels = cv.canvas.d;
    // A width change repaints the union to erase old edges. Otherwise only
    // the text band changes, so the top and bottom need no upload.
    const unchangedWidth = card + 2 * margin === previous;
    const stride = width * GLASS_SCALE * 4;
    const y0 = unchangedWidth ? 8 * GLASS_SCALE : 0;
    const y1 = (unchangedWidth ? height - 8 : height) * GLASS_SCALE;
    return {
        area: { x: (part.w - width) * GLASS_SCALE / 2, y: y0, w: width * GLASS_SCALE, h: y1 - y0 },
        pixels: Buffer.from(pixels.buffer, pixels.byteOffset + y0 * stride, (y1 - y0) * stride),
        width: card + 2 * margin,
    };
}

module.exports = { drawTurn, drawOverlay, glassFrame, etaLabel, isClusterEta, TEXTURE_SCALE, GLASS_SCALE };
