'use strict';
/**
 * screen.js - Bier Waze's screen (the Bier style of kit/bierui.js): Status (two switches and what is shown now, with
 * where it comes from) and, since 0.2.0, Move (each card's place and size, with example cards). Node 8.
 */
const UI = require('./kit/bierui');
const layout = require('./layout');

const READER = {
    idle: 'waiting', hidden: 'Waze is not on the centre screen', waiting: 'looking', 'no-eta': 'Waze not readable',
    confirming: 'reading', live: 'reading Waze', 'capture-failed': 'cannot capture the screen', unavailable: 'reader tool not running',
    'no-screen-event': 'waiting for CarPlay',
};

function createScreen(o) {
    const { settings, background } = o;
    const snap = () => (background ? background.snapshot() : { ready: false, data: {}, shown: {}, carplay: {} });
    const flip = (key) => settings.set(key, settings.get(key) === false);
    let page = 'status', chosen = layout.PARTS[0];
    const goPage = (p) => { page = p; if (p !== 'move' && background && background.setExample) background.setExample(false); };
    const statusIcon = (cv, cx, cy, c) => { cv.arc(cx, cy, 11, 14, 0, 360, c); cv.circle(cx, cy, 4, c); };
    const moveIcon = (cv, cx, cy, c) => { cv.line(cx - 14, cy, cx + 14, cy, 4, c); cv.line(cx, cy - 14, cx, cy + 14, 4, c); };

    function drawMove(cv, x0, top, right, bottom, s) {
        const ids = (target) => layout.PARTS.filter((p) => p.target === target);
        [['panel', 'Cluster'], ['hud', 'Head-up display']].forEach(([target, name], row) => {
            const y = top + row * 64;
            UI.text(cv, name, x0, y + 34, 19, UI.C.dim);
            ids(target).forEach((p, i) => UI.button(cv, 'part_' + p.id, x0 + 220 + i * 190, y, 176, 52, p.name, () => { chosen = p; }, chosen === p));
        });
        const cy = top + 140;
        UI.card(cv, x0, cy, right - x0, bottom - cy);
        const part = chosen, c = layout.centreOf(settings, part);
        UI.text(cv, part.name + (part.target === 'hud' ? ' on the HUD' : ' on the cluster'), x0 + 28, cy + 40, 24, UI.C.text, { bold: true });
        UI.text(cv, 'x ' + c.cx + '   y ' + c.cy, x0 + 28, cy + 72, 18, UI.C.dim);
        [['left', 'Left', -1, 0], ['right', 'Right', 1, 0], ['up', 'Up', 0, -1], ['down', 'Down', 0, 1]].forEach(([id, label, dx, dy], i) => {
            UI.button(cv, 'move_' + id, x0 + 28 + i * 150, cy + 96, 138, 56, label, () => layout.move(settings, part, dx, dy));
        });
        UI.stepper(cv, 'size', x0 + 28, cy + 176, 420, layout.sizeOf(settings, part) + ' %', () => layout.resize(settings, part, -1), () => layout.resize(settings, part, 1));
        UI.button(cv, 'reset', x0 + 468, cy + 178, 180, 52, 'Reset', () => layout.reset(settings, part));
        UI.toggle(cv, 'example', x0 + 700, cy + 96, 'Example cards', !!s.example, () => background && background.setExample(!s.example));
        UI.text(cv, 'Set it up parked, with the example on. It switches off after 3 minutes.', x0 + 700, cy + 180, 17, UI.C.dim);
    }

    function draw(cv) {
        const area = UI.area(cv), full = 520 + (cv.extra || 0);
        cv.fillRect(0, 0, 1600, full, UI.C.bg);
        const s = snap(), shown = s.shown || {}, right = area.right, top = area.y;
        const x0 = UI.rail(cv, area, [['status', 'Status', statusIcon], ['move', 'Move', moveIcon]], page, goPage, 80);
        if (page === 'move') { drawMove(cv, x0, top, right, area.bottom, s); return; }
        UI.toggle(cv, 'tg_cluster', x0, top, 'On the cluster', settings.get('cluster') !== false, () => flip('cluster'));
        UI.toggle(cv, 'tg_hud', x0 + 420, top, 'On the HUD', settings.get('hud') !== false, () => flip('hud'));
        const cy = top + 76, ch = area.bottom - 58 - cy;
        UI.card(cv, x0, cy, right - x0, ch);
        const row = (i, label, value, note, ok) => {
            const y = cy + 54 + i * 62;
            UI.text(cv, label, x0 + 32, y, 22, UI.C.dim);
            UI.text(cv, UI.fit(cv, value, 26, right - x0 - 520, UI.B), x0 + 240, y, 26, ok ? UI.C.text : UI.C.faint, { bold: true });
            if (note) UI.text(cv, UI.fit(cv, note, 17, 420, UI.M), right - 32 - 420, y, 17, UI.C.dim);
        };
        const reader = READER[(s.data || {}).code] || READER.idle;
        row(0, 'Arrival', shown.eta || '-', shown.etaSource === 'carplay' ? 'from CarPlay (no screen needed)' : shown.etaSource === 'screen' ? 'read from Waze on the screen' : 'no route', !!shown.eta);
        row(1, 'Turn', shown.turn || '-', shown.turn ? 'read from Waze on the screen' : 'only while Waze is on the centre screen', !!shown.turn);
        row(2, 'Limit', shown.limit ? shown.limit + ' km/h' : '-', shown.limit ? 'read from Waze on the screen' : 'only while Waze is on the centre screen', !!shown.limit);
        UI.text(cv, 'The map: Waze\'s own cluster picture (Bier Map). The centre screen can show anything else.', x0 + 32, cy + ch - 28, 17, UI.C.dim);
        const cp = s.carplay || {};
        UI.chips(cv, x0, area.bottom - 46, right, [
            ['Car', s.ready ? UI.C.green : UI.C.amber, s.ready ? 'READY' : 'not READY'],
            ['CarPlay route', cp.active ? UI.C.green : UI.C.amber, cp.active === true ? 'guiding' : cp.active === false ? 'none' : 'unknown'],
            ['Screen reader', (s.data || {}).code === 'live' ? UI.C.green : UI.C.amber, reader],
        ]);
    }
    return { draw };
}

module.exports = { createScreen };
