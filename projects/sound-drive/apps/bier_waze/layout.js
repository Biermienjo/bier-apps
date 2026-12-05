'use strict';
/**
 * layout.js - Bier Waze's cards and where they are (0.2.0). Each card has its own centre (X, Y in the pixels of its
 * screen: cluster 1920 x 720, HUD 800 x 480) and size (S, percent of its default), saved as <key>X / <key>Y / <key>S.
 */
const speedCard = require('./limit_card');

// id, setting key, screen, name, texture size (w, h), default centre (cx, cy) and shown size (sw, sh)
const PARTS = [
    { id: 'eta_cluster', key: 'etaCluster', target: 'panel', name: 'Arrival', w: 270, h: 48, cx: 960, cy: 545, sw: 270, sh: 48 },
    { id: 'turn_cluster', key: 'turnCluster', target: 'panel', name: 'Turn', turn: true, w: 160, h: 94, cx: 960, cy: 240, sw: 160, sh: 94 },
    { id: 'limit_cluster', key: 'limitCluster', target: 'panel', name: 'Limit', limit: true, w: speedCard.CARD_V.w, h: speedCard.CARD_V.h, cx: 640, cy: 182, sw: 64, sh: 96 },
    { id: 'eta_hud', key: 'etaHud', target: 'hud', name: 'Arrival', w: 230, h: 46, cx: 220, cy: 270, sw: 230, sh: 46 },
    { id: 'turn_hud', key: 'turnHud', target: 'hud', name: 'Turn', turn: true, w: 150, h: 94, cx: 415, cy: 185, sw: 150, sh: 94 },
    { id: 'limit_hud', key: 'limitHud', target: 'hud', name: 'Limit', limit: true, w: 56, h: 56, cx: 600, cy: 90, sw: 56, sh: 56 },
];
// 0.2.2: the cluster's cards live in the map window (cluster-render's `map` target, 1088 x 480 at 416,120 of the
// panel): a layer on `panel` made BMW take its own boxes away, the music player too. Places stay saved in panel pixels.
const AREA = { panel: { x: 416, y: 120, w: 1088, h: 480 }, hud: { x: 0, y: 0, w: 800, h: 480 } };
const STEP = 10, SIZES = [60, 70, 80, 90, 100, 110, 120, 135, 150, 170, 200];

const number = (settings, key, fallback) => { const v = settings.get(key); return typeof v === 'number' && isFinite(v) ? v : fallback; };
const sizeOf = (settings, part) => { const s = number(settings, part.key + 'S', 100); return SIZES.indexOf(s) >= 0 ? s : 100; };
function centreOf(settings, part) {
    return { cx: number(settings, part.key + 'X', part.cx), cy: number(settings, part.key + 'Y', part.cy) };
}
/** The card's rect on its screen, kept inside it. */
function rectOf(settings, part) {
    const area = AREA[part.target], k = sizeOf(settings, part) / 100, c = centreOf(settings, part);
    const w = Math.round(part.sw * k), h = Math.round(part.sh * k);
    return { x: Math.max(area.x, Math.min(area.x + area.w - w, Math.round(c.cx - w / 2))),
        y: Math.max(area.y, Math.min(area.y + area.h - h, Math.round(c.cy - h / 2))), w, h };
}
/** Moves a card 10 px (dx, dy are -1, 0 or 1), staying on its screen. */
function move(settings, part, dx, dy) {
    const area = AREA[part.target], c = centreOf(settings, part);
    if (dx) settings.set(part.key + 'X', Math.max(area.x, Math.min(area.x + area.w, c.cx + dx * STEP)));
    if (dy) settings.set(part.key + 'Y', Math.max(area.y, Math.min(area.y + area.h, c.cy + dy * STEP)));
}
function resize(settings, part, by) {
    const i = Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(sizeOf(settings, part)) + by));
    settings.set(part.key + 'S', SIZES[i]);
}
function reset(settings, part) {
    settings.set(part.key + 'X', part.cx); settings.set(part.key + 'Y', part.cy); settings.set(part.key + 'S', 100);
}

module.exports = { PARTS, AREA, rectOf, centreOf, sizeOf, move, resize, reset };
