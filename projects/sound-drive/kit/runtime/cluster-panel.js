'use strict';

const PANEL = { x: 0, y: 0, w: 1920, h: 720 };
// Position settings were stored relative to the central 1088 × 480 area.
const CENTER = { w: 1088, h: 480 };
const ORIGIN = { x: (PANEL.w - CENTER.w) / 2, y: (PANEL.h - CENTER.h) / 2 };

function hasPanel(client) {
    return String(client.targets || '').split(',').includes('panel:1920x720');
}

module.exports = { PANEL, CENTER, ORIGIN, hasPanel };
