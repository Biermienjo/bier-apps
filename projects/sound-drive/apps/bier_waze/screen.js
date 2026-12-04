'use strict';
/**
 * screen.js - Bier Waze's one page (0.1.0, the Bier style of kit/bierui.js): two switches (cluster, HUD) and what is
 * shown now, with where it comes from. Nathan wanted almost no settings. Node 8.
 */
const UI = require('./kit/bierui');

const READER = {
    idle: 'waiting', hidden: 'Waze is not on the centre screen', waiting: 'looking', 'no-eta': 'Waze not readable',
    confirming: 'reading', live: 'reading Waze', 'capture-failed': 'cannot capture the screen', unavailable: 'reader tool not running',
    'no-screen-event': 'waiting for CarPlay',
};

function createScreen(o) {
    const { settings, background } = o;
    const snap = () => (background ? background.snapshot() : { ready: false, data: {}, shown: {}, carplay: {} });
    const flip = (key) => settings.set(key, settings.get(key) === false);

    function draw(cv) {
        const area = UI.area(cv), full = 520 + (cv.extra || 0);
        cv.fillRect(0, 0, 1600, full, UI.C.bg);
        const s = snap(), shown = s.shown || {}, x0 = area.x + 8, right = area.right, top = area.y;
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
