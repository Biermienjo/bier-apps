'use strict';

const net = require('net');
const mgu = require('./kit/mgu');
const { conditionOf } = require('./kit/car');
const { ScaledCanvas } = require('./kit/canvas');
const { ClusterRender } = require('./cluster_render_client');
const { PANEL, CENTER, ORIGIN, hasPanel } = require('./kit/cluster-panel');
const { displayPreview } = require('./kit/display-preview');
const { menuLanguage } = require('./kit/menu-language');
const { watchRetry } = require('./kit/watch-retry');
const speedCard = require('./limit_card');

const SOCKET = '/run/waze-eta-reader/control.sock';
const READER_POLL_MS = 2000;
const SPEED_MAX_AGE = 5000, SPEED_REDRAW_MS = 200;
const TEXTURE_SCALE = 3, GLASS_SCALE = 4;
const CARD_FILL = [52, 52, 52, 232];
const ETA_CARD = { margin: 7, top: 9, faceHeight: 34, radius: 11, shadowX: 1, shadowY: -1, spread: 6, shadowAlpha: 62 };
const TURN_CARD = { margin: 12, top: 11, faceHeight: 38, radius: 13, shadowX: 3, shadowY: -2, spread: 9, shadowAlpha: 52 };
const SIZE = [70, 80, 90, 100, 110, 120, 130, 145, 160, 180, 200];   // the HUD's slider stops at 130 %, the cluster's goes on
const HUD = { x: 0, y: 0, w: 800, h: 480 };
const PARTS = [
    { row: 'WE', enabled: 'hud', keys: ['x', 'y', 'size'], base: [220, 270], target: 'hud', w: 230, h: 46 },
    { row: 'WE_CL', enabled: 'cluster', keys: ['clusterX', 'clusterY', 'clusterSize'], base: [544, 425], target: 'panel', w: 270, h: 48 },
    { row: 'WE_TH', enabled: 'turnHud', keys: ['turnHudX', 'turnHudY', 'turnHudSize'], base: [415, 185], target: 'hud', w: 118, h: 44, turn: true },
    { row: 'WE_TC', enabled: 'turnCluster', keys: ['turnClusterX', 'turnClusterY', 'turnClusterSize'], base: [544, 120], target: 'panel', w: 138, h: 56, turn: true },
    // 0.5.0: Waze's speed limit with the car's own speed beside it (limit_card.js)
    { row: 'WE_LH', enabled: 'limitHud', keys: ['limitHudX', 'limitHudY', 'limitHudSize'], base: [260, 330], target: 'hud', w: speedCard.CARD.w, h: speedCard.CARD.h, limit: true },
    { row: 'WE_LC', enabled: 'limitCluster', keys: ['limitClusterX', 'limitClusterY', 'limitClusterSize'], base: [200, 330], target: 'panel', w: speedCard.CARD.w, h: speedCard.CARD.h, limit: true },
];
const MOVES = { LEFT: [0, -10], RIGHT: [0, 10], UP: [1, -10], DOWN: [1, 10] };
const STATUS = {
    idle: ['Waiting for reader', 'Asteapta cititorul'], hidden: ['Waiting for CarPlay', 'Asteapta ecranul CarPlay'],
    waiting: ['Waiting for the next frame', 'Asteapta urmatorul cadru'],
    'no-eta': ['ETA bar could not be read', 'Bara ETA nu a putut fi citita'],
    confirming: ['Confirming ETA', 'Confirma valoarea ETA'], live: ['ETA read from Waze', 'ETA citit din Waze'],
    'capture-failed': ['Capture unavailable', 'Captura indisponibila'],
    'capture-format': ['Unknown capture format', 'Format de captura necunoscut'],
    'no-screen-event': ['Waiting for CarPlay navigation', 'Asteapta un traseu CarPlay'],
    unavailable: ['Reader unavailable', 'Cititor indisponibil'],
};
const DETAILS = {
    'capture-timeout': ['Capture timed out', 'Timp expirat la captura'],
    'missing-capture-tool': ['Capture tool missing', 'Utilitarul de captura lipseste'],
    'no-frame': ['No frame captured', 'Captura nu a produs un cadru'],
    'unreadable-frame': ['Frame unreadable', 'Cadrul nu a putut fi citit'],
    'access-denied': ['Access denied', 'Acces refuzat'],
    'capture-start-failed': ['Capture could not start', 'Captura nu a putut porni'],
    'reader-off': ['Reader is not running', 'Cititorul nu este pornit'],
};
const DEMO_ETA = { arrival: '16:28', duration: '12 min', distance: '6 km', demo: true };
const DEMO_LIMIT = { limit: 50, speed: 57, demo: true };    // above the limit, so the red shows
const DEMO_TURNS = [
    { kind: 'right', distance: '530 m', demo: true },
    { kind: 'left', distance: '70 m', demo: true },
    { kind: 'roundabout', exit: 2, distance: '100 m', demo: true },
    { kind: 'lanes', distance: '700 m', demo: true, lanes: [
        { kind: 'straight', active: true }, { kind: 'straight', active: true }, { kind: 'right', active: false },
    ] },
    { kind: 'fork-left', distance: '250 m', demo: true },
    { kind: 'fork-right', distance: '250 m', demo: true },
];

function request(command) {
    return new Promise((resolve, reject) => {
        let result = '';
        const socket = net.createConnection(SOCKET, () => socket.write(command + '\n'));
        socket.setTimeout(1500, () => socket.destroy(new Error('Request timed out')));
        socket.on('error', reject);
        socket.on('close', () => reject(new Error('Reader disconnected')));
        socket.on('data', (part) => {
            result += part.toString('utf8');
            if (result.length > 1024) socket.destroy(new Error('Response too large'));
        });
        socket.on('end', () => {
            try { resolve(JSON.parse(result)); } catch (error) { reject(error); }
        });
    });
}

function stepOf(settings, part) {
    const step = settings.get(part.keys[2]);
    return Number.isInteger(step) && SIZE[step] ? step : 3;
}

function bounds(settings, part, axis) {
    if (part.row === 'WE') return axis === 0 ? [150, 650] : [40, 440];
    const area = part.target === 'hud' ? HUD : CENTER;
    const extent = axis === 0 ? area.w : area.h, size = axis === 0 ? part.w : part.h;
    const margin = Math.ceil(size * SIZE[stepOf(settings, part)] / 200);
    // the cluster's parts reach the whole 1920 x 720 panel: a full-view map runs above and below the centre area
    if (part.target === 'panel') {
        const origin = axis === 0 ? ORIGIN.x : ORIGIN.y, full = axis === 0 ? PANEL.w : PANEL.h;
        return [margin - origin, full - origin - margin];
    }
    return [margin, extent - margin];
}

function position(settings, part, axis) {
    const value = settings.get(part.keys[axis]), [min, max] = bounds(settings, part, axis);
    return Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : part.base[axis];
}

function placement(settings, part) {
    const cluster = part.target === 'panel';
    const area = cluster ? PANEL : HUD;
    const cx = position(settings, part, 0) + (cluster ? ORIGIN.x : 0);
    const cy = position(settings, part, 1) + (cluster ? ORIGIN.y : 0);
    const scale = SIZE[stepOf(settings, part)] / 100;
    const w = Math.round(part.w * scale), h = Math.round(part.h * scale);
    if (h < 16) return null;
    return { x: Math.max(area.x, Math.min(area.x + area.w - w, Math.round(cx - w / 2))),
        y: Math.max(area.y, Math.min(area.y + area.h - h, Math.round(cy - h / 2))), w, h };
}

function etaLabel(eta) { return eta.arrival + '  ·  ' + eta.duration + '  ·  ' + eta.distance; }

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

function drawOverlay(part, value) {
    const { w, h } = part;
    const cv = new ScaledCanvas(w, h, TEXTURE_SCALE);
    cv.clear();
    const lanes = value.lanes;
    const text = part.turn ? (value.demo ? 'Demo ' : '') + value.distance : (value.demo ? 'Demo  ' : '') + etaLabel(value);
    const style = { align: 'center', font: 'bold', literal: true };
    const cluster = part.target === 'panel';
    const padding = cluster ? 14 : 9, margin = cluster ? TURN_CARD.margin : 1;
    const iconWidth = 28, leading = part.turn && value.kind !== 'lanes' ? iconWidth + (cluster ? 5 : 8) : 0;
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
    if (part.turn && value.kind.startsWith('fork-')) {
        drawFork(cv, iconCenter, y, value.kind === 'fork-left');
    } else if (part.turn && value.kind === 'roundabout') {
        const x = iconCenter;
        cv.arc(x, y, 10, 13, 0, 360, '#7a8188');
        cv.arc(x, y, 9, 13, 20, 284, '#ffffff');
        cv.polyline([[x - 10, y + 6], [x - 10, y + 15]], 4, '#ffffff');
        cv.text(String(value.exit), x, y + 5, 15, '#ffffff', { align: 'center', font: 'bold', literal: true });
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

const isClusterEta = part => part.target === 'panel' && !part.turn && !part.limit;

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

function background({ app, settings, signals, log }) {
    let data = { code: 'idle' }, pending = false, ready = false, stopped = false, leased = false;
    // 0.4.0: the frame collector (the reader's 'collect' lease), and what it keeps
    let frames = null, collecting = false, collectBusy = false;
    async function collect() {
        if (collectBusy) return;
        const wanted = !stopped && ready && !!settings.get('collect');
        if (!wanted && !collecting) return;
        collectBusy = true;
        try {
            const reply = await request(wanted ? 'collect' : 'cstop');
            frames = reply.frames || null; collecting = wanted;
        } catch (error) { frames = { count: 0, mb: 0, note: 'reader not reachable' }; }
        finally { collectBusy = false; }
        if (stopped && collecting) request('cstop').catch(() => {});
    }
    let client, connected = false;
    // the car's speed, for the card beside the limit: the signal Bier Cockpit shows
    let speed = null, speedAt = 0, speedDrawn = 0;
    const layers = new Map();
    const preview = displayPreview(signals, log, () => ready && !stopped, draw);
    const want = () => ready && PARTS.some(part => settings.get(part.enabled));
    const wantNavigation = () => ready && PARTS.some(part => !part.limit && settings.get(part.enabled));
    const wantLimit = () => ready && PARTS.some(part => part.limit && settings.get(part.enabled));
    const polling = () => want() || (ready && !!settings.get('collect'));
    const drop = (part) => {
        const layer = layers.get(part);
        if (layer) { client.drop(layer.ref); layers.delete(part); }
    };
    function close() {
        const old = client;
        client = null; connected = false;
        layers.clear();
        if (old) old.close();
    }
    function draw() {
        const now = Date.now();
        const fresh = (value, ttl) => value && now >= value.at && now - value.at < ttl ? value : null;
        const eta = fresh(data.eta, 120000), turn = fresh(data.turn, 9500), read = fresh(data.limit, 9500);
        // always there while switched on: without a limit it is still the speed
        const limit = speedCard.limitValue(read ? read.kmh : null, now - speedAt < SPEED_MAX_AGE ? speed : null);
        const sample = preview.current();
        const values = new Map();
        if (!stopped && ready) for (const part of PARTS) {
            let value = sample && sample.part === part ? sample.value : settings.get(part.enabled) && (part.limit ? limit : part.turn ? turn : eta);
            if (value && part.limit && value.demo) value = Object.assign(speedCard.limitValue(value.limit, value.speed), { demo: true });
            if (value) values.set(part, value);
        }
        if (!values.size) { close(); return; }
        if (!client) {
            const active = client = new ClusterRender('waze_eta_ro');
            active.on('ready', () => { if (client === active) { connected = true; draw(); } });
            active.on('disconnected', () => { if (client === active) connected = false; });
            active.connect();
        }
        if (!connected) return;
        for (const part of PARTS) {
            const { target } = part;
            const wanted = values.has(part) && (target !== 'panel' || hasPanel(client));
            const rect = wanted && placement(settings, part);
            let layer = layers.get(part);
            if (!rect) { drop(part); layer = null; }
            if (!rect) continue;
            const shape = JSON.stringify(rect);
            if (!layer) {
                const scale = isClusterEta(part) ? GLASS_SCALE : part.limit ? speedCard.SCALE : TEXTURE_SCALE;
                const ref = client.image(Object.assign({ target, klass: 'overlay', z: part.turn ? 13 : 12,
                    iw: part.w * scale, ih: part.h * scale, sampling: 'bilinear', fps: part.limit ? 5 : 2, contend: 0, yield: 1 }, rect));
                if (!ref) continue;
                layers.set(part, layer = { ref, target, shape });
            } else if (shape !== layer.shape) { client.set(layer.ref, rect); layer.shape = shape; }
            const value = values.get(part);
            const key = (value.demo ? 'demo:' : '') + (part.limit ? [value.kmh, value.speed, value.over].join(':') : part.turn ? [value.kind, value.exit, value.distance, JSON.stringify(value.lanes)].join(':') : etaLabel(value));
            if (layer.key === key) continue;
            if (isClusterEta(part)) {
                const frame = glassFrame(part, value, layer.width);
                if (client.pixels(layer.ref, [frame.area], frame.pixels)) {
                    layer.width = frame.width;
                    layer.key = key;
                }
            } else if (client.pixels(layer.ref, null, part.limit ? speedCard.drawLimit(part, value) : drawOverlay(part, value))) layer.key = key;
        }
    }
    async function refresh() {
        if (stopped || pending || !want() && !leased) return;
        pending = true;
        const reading = want();
        try {
            const navigation = wantNavigation(), limit = wantLimit();
            const maneuvers = PARTS.some(part => part.turn && settings.get(part.enabled));
            if (navigation || leased) data = await request(navigation ? (maneuvers ? 'start' : 'eta') : 'stop');
            leased = navigation;
            // its own lease in the reader (it runs out by itself); the answer carries the ETA and turn too
            if (limit && !stopped) data = await request('limit');
        } catch (error) {
            data = Object.assign({}, data, { code: 'unavailable', captureDetail: error.code === 'EACCES' ? 'access-denied' :
                error.code === 'ENOENT' ? 'reader-off' : '' });
        } finally { pending = false; }
        if (stopped) { if (leased) request('stop').catch(() => {}); return; }
        draw();
        if (reading !== want()) refresh();
    }
    let timer = null;
    function pollWhileEnabled() {
        if (polling() && timer === null) timer = setInterval(tick, READER_POLL_MS);
        if (!polling() && timer !== null) { clearInterval(timer); timer = null; }
    }
    function tick() { pollWhileEnabled(); draw(); refresh(); collect(); }
    const condition = watchRetry(signals, 'de.bmw.infrastructure.VehicleCondition', '1', {
        VehicleCondition: (v) => {
            const was = ready;
            ready = conditionOf(v && v.statusConditionVehicle) === 10;
            if (!ready) preview.stop();
            // the drive over: the collector switches itself off, so it never runs on unnoticed
            if (was && !ready && settings.get('collect')) settings.set('collect', false);
            tick();
        },
    }, log, { pollMs: 10000, poll: () => PARTS.some(part => settings.get(part.enabled)) || !!settings.get('collect') });
    const speedWatch = watchRetry(signals, 'de.bmw.infotainment.vehicle.Vehicle2', '1', {
        statusCarSpeed2: (v) => {
            const kmh = speedCard.speedKmh(v);
            if (kmh === null) return;
            speed = kmh; speedAt = Date.now();
            if (wantLimit() && speedAt - speedDrawn >= SPEED_REDRAW_MS) { speedDrawn = speedAt; draw(); }
        },
    }, log, { pollMs: 1000, poll: wantLimit });
    settings.onChange(tick);
    app.on('shutdown', () => {
        stopped = true;
        if (collecting) request('cstop').catch(() => {});
        clearInterval(timer); preview.stop(); close();
        if (!pending && leased) request('stop').catch(() => {});
        condition.stop(); speedWatch.stop();
    });
    const clearFrames = () => request('cclear').then(r => { frames = r.frames || null; }).catch(() => {});
    const keptFrames = () => request('cstat').then(r => { frames = r.frames || null; }).catch(() => {});
    return { refresh, preview, clearFrames, keptFrames, snapshot: () => ({ data, ready, frames, speed: Date.now() - speedAt < SPEED_MAX_AGE ? speed : null, clusterVisible: PARTS.some(part => part.target === 'panel' && layers.has(part)) }) };
}

function start(ctx) {
    const { app, ui, settings, background } = ctx;
    const language = menuLanguage(ctx), { t } = language;
    const samples = PARTS.map(part => (part.limit ? [DEMO_LIMIT] : part.turn ? DEMO_TURNS : [DEMO_ETA]).map(value => ({ part, value })));
    const selected = () => background && background.preview.selected();
    const adjustable = part => settings.get(part.enabled) || selected() && selected().part === part;
    const shown = new Map();
    const set = (key, value) => { if (settings.get(key) !== value) settings.set(key, value); };
    function show(method, id, value) {
        const key = method + id;
        if (shown.get(key) === value) return;
        shown.set(key, value); ui[method](id, value);
    }
    const sections = PARTS.map(part => ({ part, slider: ui.comp(part.row + '_SIZE') }));
    for (const [index, { part, slider }] of sections.entries()) {
        const { row, enabled, keys, base } = part;
        for (const [sampleIndex, sample] of samples[index].entries()) {
            ui.onClick(row + '_DEMO' + sampleIndex, () => {
                if (!background || !background.snapshot().ready) return;
                background.preview.toggle(sample);
                render();
            });
        }
        ui.onClick(row + '_ON', () => set(enabled, !settings.get(enabled)));
        for (const [direction, [axis, delta]] of Object.entries(MOVES)) {
            ui.onClick(row + '_' + direction, () => {
                const [min, max] = bounds(settings, part, axis), next = position(settings, part, axis) + delta;
                if (adjustable(part) && next >= min && next <= max) set(keys[axis], next);
            });
        }
        ui.onClick(row + '_RESET', () => { if (adjustable(part)) { set(keys[0], base[0]); set(keys[1], base[1]); } });
        if (slider && slider.on) slider.on('changed', step => { if (adjustable(part) && SIZE[step]) set(keys[2], step); });
    }
    function render() {
        if (!ui.isVisible('MAIN')) return;
        const state = background ? background.snapshot() : { data: {}, ready: false };
        if (language.render()) shown.clear();
        const { data } = state;
        const detail = DETAILS[data.captureDetail];
        const diagnostic = detail ? t(...detail) : String(data.captureDetail || '').replace(/^exit:/, t('Code ', 'Cod ')).replace(' bytes', t(' bytes', ' octeti'));
        const any = PARTS.some(part => settings.get(part.enabled));
        const status = !any ? t('Display disabled', 'Afisare dezactivata') : !state.ready ? t('Waiting for READY', 'Asteapta starea READY') :
            t(...(STATUS[data.code] || STATUS.idle)) + (diagnostic ? ' · ' + diagnostic : '');
        show('text', 'WE_STATUS', status);
        show('checked', 'WE_COLLECT', !!settings.get('collect'));
        const kept = state.frames;
        show('text', 'WE_COLLECT_STATUS', kept ? kept.count + t(' frames · ', ' cadre · ') + kept.mb + ' MB' + (kept.note ? ' · ' + kept.note : '') :
            t('Kept frames · —', 'Cadre salvate · —'));
        show('enabled', 'WE_COLLECT_CLEAR', !settings.get('collect'));
        show('text', 'WE_ETA', data.eta ? etaLabel(data.eta) : t('Estimated arrival', 'Sosire estimata') + ' · —');
        const shownLimit = data.limit ? speedCard.limitValue(data.limit.kmh, state.speed) : null;
        show('text', 'WE_LIMIT_STATUS', t('Limit read', 'Limita citita') + ' · ' + (data.limit ? data.limit.kmh + ' km/u' : '—') +
            (shownLimit && shownLimit.speed !== null ? t(' · your speed ', ' · viteza ') + shownLimit.speed : ''));
        show('text', 'WE_MAP_STATUS', state.clusterVisible ? t('Waze overlay on cluster', 'Afisaj Waze pe bord') :
            t('Waiting for cluster overlay', 'Asteapta afisajul pe bord'));
        show('text', 'WE_DEMO_STATUS', background && background.preview.current() ?
            t('Demo active', 'Demo activ') : t('Demo requires READY and standstill', 'Demo disponibil in READY cu masina oprita'));
        show('enabled', 'WE_DEMO_STOP', !!selected());
        for (const { part, slider } of sections) {
            const { row } = part, enabled = !!adjustable(part), step = stepOf(settings, part);
            show('checked', row + '_ON', !!settings.get(part.enabled));
            show('text', row + '_POS', t('Position · ', 'Pozitie · ') + position(settings, part, 0) + ', ' + position(settings, part, 1) + ' px');
            for (const [direction, [axis, delta]] of Object.entries(MOVES)) {
                const [min, max] = bounds(settings, part, axis), next = position(settings, part, axis) + delta;
                show('enabled', row + '_' + direction, enabled && next >= min && next <= max);
            }
            show('enabled', row + '_SIZE', enabled);
            show('enabled', row + '_RESET', enabled);
            if (shown.get(row + ':step') !== step) {
                shown.set(row + ':step', step);
                ui.cells(row + '_SIZE', 0, { TextDescription: t('Size · ', 'Marime · ') + SIZE[step] + '%' });
                if (slider && slider.setStepValue) slider.setStepValue(step);
                else ui.cells(row + '_SIZE', 0, { Value: step });
            }
        }
    }
    function stopDemo() {
        if (background) background.preview.stop();
    }
    ui.onClick('WE_DEMO_STOP', () => { stopDemo(); render(); });
    ui.onClick('WE_COLLECT', () => set('collect', !settings.get('collect')));
    ui.onClick('WE_COLLECT_CLEAR', () => { if (background && !settings.get('collect')) background.clearFrames(); });
    let timer;
    function visible(open) {
        clearInterval(timer);
        if (open) { shown.clear(); if (background) background.keptFrames(); render(); timer = setInterval(render, 1000); }
        else stopDemo();
    }
    ui.onVisible((name, open) => { if (name === 'MAIN') visible(open); });
    settings.onChange(render);
    app.on('shutdown', () => visible(false));
    visible(ui.isVisible('MAIN'));
}

mgu.run({ background, start });
