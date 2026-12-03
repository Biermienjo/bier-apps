'use strict';
/**
 * screen.js - Bier Route's screen in the Bier style (0.6.0, kit/bierui.js, as Bier View and Bier Heat). An overview
 * with every part's switch, a page per kind (arrival, turns, speed) with the HUD and the cluster side by side, and
 * the frame collector. It only reads and writes the settings the old menu used, so nothing has to be set again.
 * Node 8.
 */
const UI = require('./kit/bierui');
const speedCard = require('./limit_card');

const STEP = 10;
/** The pages with parts: [id, rail label, title, [HUD part row, cluster part row]]. */
const KINDS = [['arrival', 'Arrival', 'Arrival time', ['WE', 'WE_CL']], ['turns', 'Turns', 'Next turn', ['WE_TH', 'WE_TC']],
    ['speed', 'Speed', 'Limit and your speed', ['WE_LH', 'WE_LC']], ['alerts', 'Alerts', 'Waze alerts', ['WE_AH', 'WE_AC']]];
const TURN_DEMOS = ['Right', 'Left', 'Round', 'Lanes', 'Keep L', 'Keep R'];
const SCREEN_NAME = { hud: 'Head-up display', panel: 'Instrument cluster' };
const MOVES = [['LEFT', 'Left', 0, -STEP], ['RIGHT', 'Right', 0, STEP], ['UP', 'Up', 1, -STEP], ['DOWN', 'Down', 1, STEP]];

const ICONS = {
    overview: (cv, cx, cy, c) => [[-13, -13], [3, -13], [-13, 3], [3, 3]].forEach((o) => cv.roundRect(cx + o[0], cy + o[1], 11, 11, 3, c)),
    arrival: (cv, cx, cy, c) => { cv.arc(cx, cy, 12, 15, 0, 360, c); cv.line(cx, cy, cx, cy - 8, 3, c); cv.line(cx, cy, cx + 7, cy + 3, 3, c); },
    turns: (cv, cx, cy, c) => { cv.line(cx - 8, cy + 14, cx - 8, cy - 3, 4, c); cv.line(cx - 8, cy - 3, cx + 11, cy - 3, 4, c);
        cv.line(cx + 4, cy - 10, cx + 12, cy - 3, 4, c); cv.line(cx + 4, cy + 4, cx + 12, cy - 3, 4, c); },
    speed: (cv, cx, cy, c) => { cv.arc(cx, cy, 11, 15, 0, 360, c); cv.circle(cx, cy, 4, c); },
    alerts: (cv, cx, cy, c) => { cv.polyline([[cx - 14, cy + 11], [cx, cy - 14], [cx + 14, cy + 11], [cx - 14, cy + 11]], 3, c); cv.line(cx, cy - 4, cx, cy + 3, 3, c); },
    frames: (cv, cx, cy, c) => { cv.roundRect(cx - 15, cy - 10, 30, 22, 5, c); cv.circle(cx, cy + 1, 7, UI.C.rail); cv.circle(cx, cy + 1, 3, c); },
};

/**
 * o: settings, background (may be undefined), parts, sizes, samples (per part: the preview's values),
 *    bounds(settings, part, axis), position(settings, part, axis), stepOf(settings, part), statusText(code),
 *    etaLabel(eta)
 */
function createScreen(o) {
    const { settings, background, parts } = o;
    let page = 'overview', keptAt = 0;
    const set = (key, value) => { if (settings.get(key) !== value) settings.set(key, value); };
    const partOf = (row) => parts.find((p) => p.row === row);
    const preview = () => (background ? background.preview : null);
    const selected = () => preview() && preview().selected();
    const adjustable = (part) => !!(settings.get(part.enabled) || selected() && selected().part === part);
    const snapshot = () => (background ? background.snapshot() : { data: {}, ready: false, frames: null });
    const maxStep = (part) => (part.target === 'hud' ? 6 : o.sizes.length - 1);

    const act = {
        toggle: (part) => set(part.enabled, !settings.get(part.enabled)),
        move: (part, axis, delta) => {
            const [min, max] = o.bounds(settings, part, axis), next = o.position(settings, part, axis) + delta;
            if (adjustable(part) && next >= min && next <= max) set(part.keys[axis], next);
        },
        reset: (part) => { if (adjustable(part)) { set(part.keys[0], part.base[0]); set(part.keys[1], part.base[1]); } },
        size: (part, by) => {
            const step = Math.max(0, Math.min(maxStep(part), o.stepOf(settings, part) + by));
            if (adjustable(part)) set(part.keys[2], step);
        },
        demo: (part, i) => { if (background && snapshot().ready) preview().toggle(o.samples[parts.indexOf(part)][i]); },
        stopDemo: () => { if (preview()) preview().stop(); },
        collect: () => set('collect', !settings.get('collect')),
        clearFrames: () => { if (background && !settings.get('collect')) background.clearFrames(); },
        clearUnknown: () => { if (background) background.clearUnknown(); },
        go: (id) => { page = id; },
    };

    function partCard(cv, x, y, w, h, part, kind) {
        const on = !!settings.get(part.enabled), can = adjustable(part), id = part.row;
        UI.card(cv, x, y, w, h);
        UI.text(cv, SCREEN_NAME[part.target], x + 28, y + 44, 26, UI.C.text, { bold: true });
        UI.toggle(cv, 'on_' + id, x + w - 148, y + 14, on ? 'On' : 'Off', on, () => act.toggle(part));
        UI.text(cv, 'Size', x + 28, y + 92, 18, UI.C.dim);
        UI.stepper(cv, 'size_' + id, x + 110, y + 68, w - 138, o.sizes[o.stepOf(settings, part)] + ' %',
            () => act.size(part, -1), () => act.size(part, 1));
        const each = (w - 56 - 40) / 5;
        MOVES.forEach((m, i) => UI.button(cv, m[0] + '_' + id, x + 28 + i * (each + 10), y + 142, each, 52, m[1], () => act.move(part, m[2], m[3])));
        UI.button(cv, 'RESET_' + id, x + 28 + 4 * (each + 10), y + 142, each, 52, 'Reset', () => act.reset(part));
        UI.text(cv, UI.fit(cv, can ? 'Position ' + o.position(settings, part, 0) + ', ' + o.position(settings, part, 1) + ' px, 10 px a press'
            : 'Switch it on or start a demo to move and size it', 17, w - 56, UI.M), x + 28, y + 224, 17, can ? UI.C.text : UI.C.faint);
        const now = selected(), samples = o.samples[parts.indexOf(part)];
        if (kind === 'turns') {
            const small = (w - 56 - 50) / 6;
            TURN_DEMOS.forEach((label, i) => UI.button(cv, 'demo' + i + '_' + id, x + 28 + i * (small + 10), y + 240, small, 48, label,
                () => act.demo(part, i), now === samples[i]));
        } else if (kind === 'speed' && part.target === 'panel') {
            // 0.8.4: the cluster's card can be the sign alone (BMW's own speed stays in view)
            const withSpeed = settings.get('limitClusterSpeed') === true, half = (w - 66) / 2;
            UI.button(cv, 'demo0_' + id, x + 28, y + 240, half, 48, 'Demo: limit 50', () => act.demo(part, 0), now === samples[0]);
            UI.button(cv, 'withspeed_' + id, x + 38 + half, y + 240, half, 48, withSpeed ? 'Your speed: shown' : 'Only the limit',
                () => set('limitClusterSpeed', !withSpeed), withSpeed);
        } else {
            UI.button(cv, 'demo0_' + id, x + 28, y + 240, w - 56, 48, kind === 'speed' ? 'Demo: limit 50, driving 57' : kind === 'alerts' ? 'Demo: speed camera in 200 m' : 'Demo arrival',
                () => act.demo(part, 0), now === samples[0]);
        }
        UI.text(cv, snapshot().ready ? 'A demo shows only while standing still' : 'A demo needs READY and standing still',
            x + 28, y + 314, 16, UI.C.dim);
    }

    function overview(cv, x, top, w, bottom, state) {
        const data = state.data || {}, each = (w - 60) / 4, h = Math.min(330, bottom - top);
        const turn = data.turn, limit = data.limit ? data.limit.kmh : null;
        const shown = speedCard.limitValue(limit, state.speed === undefined ? null : state.speed);
        const values = {
            arrival: data.eta ? [data.eta.arrival, data.eta.duration + ', ' + data.eta.distance] : ['-', 'No arrival time read'],
            turns: turn ? [turn.distance || '-', turn.kind + (turn.exit ? ', exit ' + turn.exit : '')] : ['-', 'No turn read'],
            // as on the card: your speed, red above the limit
            speed: [shown.speed === null ? '-' : shown.speed + ' km/u', limit === null ? 'No limit read' : 'Waze limit ' + limit + ' km/u'],
            alerts: data.alert ? [data.alert.distance, data.alert.kind === 'camera' ? 'Speed camera' : 'Alert ahead'] : ['-', 'No alert shown'],
        };
        KINDS.forEach((k, i) => {
            const cx = x + i * (each + 20);
            UI.card(cv, cx, top, each, h);
            UI.text(cv, k[2], cx + 24, top + 40, 22, UI.C.dim, { bold: true });
            UI.text(cv, UI.fit(cv, values[k[0]][0], 46, each - 48, UI.B), cx + 24, top + 102, 46,
                k[0] === 'speed' && shown.over ? UI.C.red : UI.C.text, { bold: true });
            UI.text(cv, UI.fit(cv, values[k[0]][1], 18, each - 48, UI.M), cx + 24, top + 134, 18, UI.C.dim);
            k[3].forEach((row, j) => {
                const part = partOf(row), on = !!settings.get(part.enabled);
                UI.button(cv, 'quick_' + row, cx + 24, top + 156 + j * 58, each - 48, 48,
                    (part.target === 'hud' ? 'HUD: ' : 'Cluster: ') + (on ? 'On' : 'Off'), () => act.toggle(part), on);
            });
            UI.button(cv, 'open_' + k[0], cx + 24, top + h - 58, each - 48, 44, 'Size and position', () => act.go(k[0]));
        });
    }

    function framesPage(cv, x, top, w, bottom, state) {
        UI.card(cv, x, top, w, Math.min(330, bottom - top));
        UI.text(cv, 'Keep screen pictures to calibrate the reader', x + 32, top + 44, 26, UI.C.text, { bold: true });
        const on = !!settings.get('collect'), kept = state.frames;
        UI.toggle(cv, 'collect', x + 32, top + 68, 'Keep frames this drive', on, act.collect);
        UI.text(cv, kept ? kept.count + ' frames, ' + kept.mb + ' MB' + (kept.note ? ' - ' + kept.note : '') : 'Kept frames: -',
            x + 32, top + 170, 30, UI.C.text, { bold: true });
        UI.text(cv, UI.fit(cv, 'Start a route in Waze. Only about the last 22 minutes are kept. It switches off when the drive ends.', 18, w - 64, UI.M),
            x + 32, top + 208, 18, UI.C.dim);
        UI.text(cv, 'The pictures show your map. Fetch them with Phone Terminal.', x + 32, top + 234, 18, UI.C.dim);
        if (on) UI.text(cv, 'Switch keeping off to delete them.', x + 32, top + 290, 18, UI.C.faint);
        else UI.button(cv, 'collect_clear', x + 32, top + 262, 320, 48, 'Delete kept frames', act.clearFrames);
        // 0.7.1: the reader keeps small crops of signs, alerts and arrows it could not read, by itself
        const unknown = (state.data || {}).unknown;
        UI.text(cv, 'Unreadable crops kept: ' + (typeof unknown === 'number' ? unknown : '-'), x + w / 2, top + 292, 18, UI.C.dim);
        if (typeof unknown === 'number' && unknown > 0) UI.button(cv, 'unknown_clear', x + w - 330, top + 262, 300, 48, 'Delete these', act.clearUnknown);
    }

    function draw(cv, now) {
        const area = UI.area(cv), state = snapshot();
        cv.fillRect(0, 0, 1600, 520 + (cv.extra || 0), UI.C.bg);
        const rail = [['overview', 'Overview', ICONS.overview]].concat(KINDS.map((k) => [k[0], k[1], ICONS[k[0]]]), [['frames', 'Frames', ICONS.frames]]);
        const x0 = UI.rail(cv, area, rail, page, act.go, 70);
        const kind = KINDS.find((k) => k[0] === page);
        UI.text(cv, kind ? kind[2] : page === 'frames' ? 'Frame collector' : 'Overview', x0 + 4, area.y + 36, 28, UI.C.text, { bold: true });
        if (selected()) UI.button(cv, 'demo_stop', area.right - 220, area.y, 220, 50, 'Stop demo', act.stopDemo, true);
        const top = area.y + 66, bottom = area.bottom - 56, w = area.right - x0;
        if (kind) {
            const each = (w - 20) / 2;
            kind[3].forEach((row, i) => partCard(cv, x0 + i * (each + 20), top, each, Math.min(330, bottom - top), partOf(row), kind[0]));
        } else if (page === 'frames') {
            const at = now === undefined ? Date.now() : now;
            if (background && at - keptAt > 2000) { keptAt = at; background.keptFrames(); }
            framesPage(cv, x0, top, w, bottom, state);
        } else overview(cv, x0, top, w, bottom, state);
        const any = parts.some((p) => settings.get(p.enabled));
        const pace = state.data && state.data.pace && state.data.pace.everyMs ? ' · every ' + (state.data.pace.everyMs / 1000).toFixed(1) + ' s' : '';
        const status = !any ? 'All displays off' : !state.ready ? 'Waiting for READY' : o.statusText((state.data || {}).code) + pace;
        UI.chips(cv, x0, area.bottom - 44, area.right, [
            ['Reader', !any ? UI.C.grey : state.ready ? UI.C.green : UI.C.amber, status],
            ['Cluster', state.clusterVisible ? UI.C.green : UI.C.grey, state.clusterVisible ? 'Shown' : 'Nothing shown'],
            ['Demo', preview() && preview().current() ? UI.C.amber : UI.C.grey, preview() && preview().current() ? 'Running' : 'Off'],
        ]);
    }

    return { draw, act, page: () => page };
}

module.exports = { createScreen, KINDS };
