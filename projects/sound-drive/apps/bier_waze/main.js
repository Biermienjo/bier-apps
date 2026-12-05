'use strict';
/**
 * Bier Waze (0.2.0) - one app for Waze on the cluster and the HUD (Nathan, 4 Dec 2026: Bier Cockpit and Bier Route
 * removed; one app, almost no settings, BMW's own speed and music player, from us only the arrival, the turn and the
 * limit). Built from Bier Route (metil31's Waze ETA iOS, MIT).
 *
 * - The map: Waze's own cluster picture, which waze-on-cluster (with Bier Map) shows in BMW's map window. CarPlay sends
 *   it as a stream of its own, so the centre screen can show anything.
 * - The arrival: from CarPlay itself (ProjectedModeGuiding.waypoints, carplay_eta.js), so it needs no Waze on the
 *   centre screen; the screen reader's reading only when CarPlay sends none.
 * - The turn and the limit: Waze sends neither to the car, so they are read from the centre screen (the Bier Route
 *   Reader tool) whenever Waze is on it, counted down with the car's speed and held a while (countdown.js).
 * - Places and sizes: every card can be moved and resized on its own (0.2.0, the Move page; layout.js), with example
 *   cards to set them up parked. Defaults: the limit sign small top left in Waze's window, the turn card above and the
 *   arrival pill below the map; on the HUD the limit top right.
 * - A probe (for Nathan's test): what CarPlay sends into ProjectedModeGuiding and CarPlayManager goes to the app's log
 *   ("carplay ..."), so a ride shows whether anything beyond the arrival comes.
 */

const net = require('net');
const fs = require('fs');
const mgu = require('./kit/mgu');
const { conditionOf } = require('./kit/car');
const { ClusterRender } = require('./cluster_render_client');
const G = require('./kit/gauges');
const { watchRetry } = require('./kit/watch-retry');
const speedCard = require('./limit_card');
const { Odometer, Countdown } = require('./countdown');
const cards = require('./cards');
const { decodeWaypoints } = require('./carplay_eta');
const { createScreen } = require('./screen');
const { PARTS, AREA, rectOf } = require('./layout');
// where a card is drawn: the cluster's on the map window (never on `panel`, see layout.js), in its own pixels
const targetOf = (part) => (part.target === 'panel' ? 'map' : part.target);
const placeOf = (settings, part) => {
    const r = rectOf(settings, part);
    return part.target === 'panel' ? { x: r.x - AREA.panel.x, y: r.y - AREA.panel.y, w: r.w, h: r.h } : r;
};
const hasMap = (client) => String(client.targets || '').split(',').some((t) => /^map:/.test(t));

const SOCKET = '/run/waze-eta-reader/control.sock';
const POLL_MS = 250;
const LIMIT_HOLD_MS = 20000;            // a limit read is kept this long without a new reading
const TURN_TTL = 6500, READ_ETA_TTL = 120000, LIMIT_TTL = 5500;
const CARPLAY_ETA_MS = 300000;          // CarPlay sends the arrival when it changes: a reading counts this long
const PGUIDE = 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding';
const CARPLAY = 'de.bmw.infotainment.a4a.carplay.CarPlayManager';
// 0.2.3 probe: the car's own guidance data, never looked at before: do a phone's turns arrive there?
const GUIDANCE = 'de.bmw.infotainment.navigation.guiding.Guidance';
const EVENTS = 'de.bmw.infotainment.navigation.guiding.GuidanceEventList';
const EVENTS_EVERY_MS = 3000;
const EVENTS_QUERY = { viewConfigs: [{ viewport: { startPoint: { anchorPoint: { standardReferencePoint: 'CCP' }, offsets: [] },
    maxElementCount: 10, endPoints: [], includedTypes: ['INCLUDE_ACTIVE_MANEUVERS', 'INCLUDE_ALONG_MAIN_ROAD', 'INCLUDE_DESTINATIONS'] },
    options: [], minimumUpdateIntervalMs: 1000, segmentItemRasterLength: 100 }] };

const EXAMPLE_MS = 180000;              // example cards switch themselves off
const EXAMPLE = { eta: { arrival: '16:28', duration: '12 min', distance: '6 km' }, turn: { kind: 'right', distance: '300 m' }, limit: 50 };

function request(command) {
    return new Promise((resolve, reject) => {
        let result = '';
        const socket = net.createConnection(SOCKET, () => socket.write(command + '\n'));
        socket.setTimeout(1500, () => socket.destroy(new Error('Request timed out')));
        socket.on('error', reject);
        socket.on('close', () => reject(new Error('Reader disconnected')));
        socket.on('data', (part) => {
            result += part.toString('utf8');
            if (result.length > 4096) socket.destroy(new Error('Response too large'));
        });
        socket.on('end', () => { try { resolve(JSON.parse(result)); } catch (error) { reject(error); } });
    });
}

function background({ app, settings, signals, log }) {
    let data = { code: 'idle' }, pending = false, ready = false, stopped = false, leased = false;
    let client = null, connected = false;
    const layers = new Map();
    let speed = null, speedAt = 0;
    const odo = new Odometer(), turnCount = new Countdown();
    let heldLimit = null, shown = {};
    // the arrival from CarPlay: the last decoded waypoints, and whether CarPlay says a route is being guided
    let carplay = { eta: null, at: 0, active: null }, lastWhy = '';

    const on = (part) => settings.get(part.target === 'hud' ? 'hud' : 'cluster') !== false;
    const want = () => ready && PARTS.some(on);
    // example cards for setting the places up (also parked, not in READY)
    let example = false, exampleTimer = null;
    function setExample(on2) {
        example = !!on2;
        clearTimeout(exampleTimer);
        if (example) exampleTimer = setTimeout(() => setExample(false), EXAMPLE_MS);
        draw();
    }
    const fresh = (value, ttl, now) => value && now >= value.at && now - value.at < ttl ? value : null;

    /** What is shown now: { eta, etaSource, turn, limit } (also for the screen). */
    function current(now) {
        odo.add(now, speedAt ? speed : 0);
        const cp = carplay.eta && carplay.active !== false && now - carplay.at < CARPLAY_ETA_MS ? carplay.eta : null;
        const readEta = fresh(data.eta, READ_ETA_TTL, now);
        const eta = cp || readEta || null;
        const rawTurn = fresh(data.turn, TURN_TTL, now);
        let turn = null;
        if (rawTurn) {
            turnCount.feed(rawTurn.kind + '|' + (rawTurn.exit || ''), rawTurn.distance, typeof rawTurn.seen === 'number' ? rawTurn.seen : rawTurn.at, odo);
            turn = Object.assign({}, rawTurn, { distance: turnCount.value(odo) || rawTurn.distance });
        } else turnCount.clear();
        const rawLimit = fresh(data.limit, LIMIT_TTL, now);
        if (rawLimit && typeof rawLimit.kmh === 'number') heldLimit = { kmh: rawLimit.kmh, at: now };
        const limit = heldLimit && now - heldLimit.at < LIMIT_HOLD_MS ? heldLimit.kmh : null;
        return { eta, etaSource: cp ? 'carplay' : readEta ? 'screen' : '', turn, limit };
    }

    function close() {
        const old = client;
        client = null; connected = false;
        layers.clear();
        if (old) old.close();
    }
    function draw() {
        const now = Date.now();
        const c = example ? Object.assign({ etaSource: '' }, EXAMPLE) : current(now);
        shown = { eta: c.eta ? cards.etaLabel(c.eta) : null, etaSource: c.etaSource, turn: c.turn ? c.turn.distance : null, limit: c.limit };
        // why there is or is not an arrival, in the log when it changes (0.1.1)
        const why = 'arrival ' + (c.etaSource || 'none') + ', reader ' + (data.code || '-') + ', screen eta ' + (data.eta ? 'yes' : 'no') +
            ', carplay ' + (carplay.eta ? 'eta' : 'no eta') + ' active=' + carplay.active;
        if (ready && !example && why !== lastWhy) { lastWhy = why; log.info(why); }
        const values = new Map();
        if (!stopped && (ready || example)) for (const part of PARTS) {
            if (!on(part)) continue;
            const value = part.limit ? (c.limit === null ? null : { kmh: c.limit, speed: null, over: false, signOnly: true })
                : part.turn ? c.turn : c.eta;
            if (value) values.set(part, value);
        }
        if (!values.size) { close(); return; }
        if (!client) {
            const active = client = new ClusterRender('bier_waze');
            active.on('ready', () => { if (client === active) { connected = true; draw(); } });
            active.on('disconnected', () => { if (client === active) connected = false; });
            active.connect();
        }
        if (!connected) return;
        for (const part of PARTS) {
            const wanted = values.has(part) && (part.target !== 'panel' || hasMap(client));
            let layer = layers.get(part);
            if (!wanted) { if (layer) { client.drop(layer.ref); layers.delete(part); } continue; }
            const rect = placeOf(settings, part), shape = JSON.stringify(rect);
            if (!layer) {
                const scale = cards.isClusterEta(part) ? cards.GLASS_SCALE : part.limit ? speedCard.SCALE : cards.TEXTURE_SCALE;
                const ref = client.image(Object.assign({ target: targetOf(part), klass: 'overlay', z: part.turn ? 13 : 12,
                    iw: part.w * scale, ih: part.h * scale, sampling: 'bilinear', fps: part.limit || part.turn ? 5 : 2, contend: 0, yield: 1 }, rect));
                if (!ref) continue;
                layers.set(part, layer = { ref, shape });
            } else if (layer.shape !== shape) { client.set(layer.ref, rect); layer.shape = shape; }
            const value = values.get(part);
            const key = part.limit ? 's' + value.kmh : part.turn ? [value.kind, value.exit, value.distance, JSON.stringify(value.lanes)].join(':') : cards.etaLabel(value);
            if (layer.key === key) continue;
            if (cards.isClusterEta(part)) {
                const frame = cards.glassFrame(part, value, layer.width);
                if (client.pixels(layer.ref, [frame.area], frame.pixels)) { layer.width = frame.width; layer.key = key; }
            } else if (client.pixels(layer.ref, null, part.limit ? speedCard.drawLimit(part, value) : cards.drawOverlay(part, value))) layer.key = key;
        }
    }

    // the screen reader (Waze on the centre screen): the turn with the arrival, and the limit
    async function refresh() {
        if (stopped || pending || (!want() && !leased)) return;
        pending = true;
        try {
            const wanted = want();
            if (wanted || leased) data = await request(wanted ? 'start' : 'stop');
            leased = wanted;
            if (wanted && !stopped) data = await request('limit');
        } catch (error) {
            data = Object.assign({}, data, { code: 'unavailable', captureDetail: error.code === 'ENOENT' ? 'reader-off' : '' });
        } finally { pending = false; }
        if (stopped) { if (leased) request('stop').catch(() => {}); return; }
        draw();
    }
    let timer = null;
    function pollWhileWanted() {
        if (want() && timer === null) timer = setInterval(tick, POLL_MS);
        if (!want() && timer !== null) { clearInterval(timer); timer = null; draw(); refresh(); }
    }
    function tick() { pollWhileWanted(); draw(); refresh(); }

    // ---- the probe: what CarPlay sends (Nathan's test, 0.1.0) ----
    const probed = {};
    function probe(name, v, everyMs) {
        let text;
        try { text = JSON.stringify(v); } catch (e) { text = String(v); }
        const p = probed[name] || (probed[name] = { text: '', at: 0 });
        const now = Date.now();
        if (text === p.text || now - p.at < (everyMs || 0)) return;
        p.text = text; p.at = now;
        log.info('carplay ' + name + ': ' + (text || '').slice(0, 700));
    }
    // the fields the unit's catalog has for ProjectedModeGuiding, once, for the next version (read only if allowed)
    setTimeout(() => {
        try {
            const cat = fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8');
            const i = cat.indexOf('projectedmodeguiding.ProjectedModeGuiding');
            if (i < 0) { log.info('carplay catalog: no ProjectedModeGuiding'); return; }
            const part = cat.slice(i, i + 20000), names = {};
            const re = /"name"\s*:\s*"([A-Za-z0-9_]+)"/g;
            let m;
            while ((m = re.exec(part)) && Object.keys(names).length < 80) names[m[1]] = true;
            log.info('carplay catalog ProjectedModeGuiding names: ' + Object.keys(names).join(' '));
        } catch (e) { log.info('carplay catalog: not readable (' + (e.code || e.message) + ')'); }
    }, 5000);

    const watches = [];
    // the maneuver list, asked every few seconds while in READY; logged when what it holds changes
    let eventsProxy = null, eventsBusy = false;
    async function askEvents() {
        if (eventsBusy || !ready || stopped || !signals.proxy || !signals.call) return;
        eventsBusy = true;
        try {
            if (!eventsProxy) eventsProxy = await signals.proxy(EVENTS, 'Main_Instance');
            const reply = await signals.call(eventsProxy, 'queryContent', EVENTS_QUERY, 1800);
            const view = reply && Array.isArray(reply.viewContent) ? reply.viewContent[0] : null;
            const list = view && Array.isArray(view.eventsInView) ? view.eventsInView : [];
            probe('events', { count: list.length, first: list.slice(0, 2) }, 10000);
        } catch (error) {
            probe('events error', String(error && error.message || error).slice(0, 160), 60000);
        } finally { eventsBusy = false; }
    }
    const eventsTimer = setInterval(askEvents, EVENTS_EVERY_MS);
    watches.push(watchRetry(signals, GUIDANCE, 'Main_Instance', {
        guidanceState: (v) => probe('guidance state', v, 5000),
        guidingProvider: (v) => probe('guidance provider', v, 5000),
        nextIntersection: (v) => probe('guidance nextIntersection', v, 10000),
    }, log, { pollMs: 15000, poll: () => ready }));
    watches.push(watchRetry(signals, 'de.bmw.infrastructure.VehicleCondition', '1', {
        VehicleCondition: (v) => {
            ready = conditionOf(v && v.statusConditionVehicle) === 10;
            if (!ready) {                    // a new drive starts afresh
                heldLimit = null; turnCount.clear();
                data = Object.assign({}, data, { turn: null, limit: null, eta: null });
            }
            tick();
        },
    }, log, { pollMs: 10000 }));
    watches.push(watchRetry(signals, 'de.bmw.infotainment.vehicle.Vehicle2', '1', {
        statusCarSpeed2: (v) => { const kmh = speedCard.speedKmh(v); if (kmh !== null) { speed = kmh; speedAt = Date.now(); } },
    }, log, { pollMs: 2000, poll: want }));
    watches.push(watchRetry(signals, PGUIDE, 'Main_Instance', {
        waypoints: (v) => {
            probe('waypoints', v, 30000);
            const eta = decodeWaypoints(v);
            if (eta) { carplay.eta = eta; carplay.at = Date.now(); } else if (carplay.eta) { carplay.eta = null; }
            draw();
        },
        currentLaneGuiding: (v) => probe('currentLaneGuiding', v, 5000),
        currentRoad: (v) => probe('currentRoad', v, 5000),
    }, log, { pollMs: 15000, poll: () => ready }));
    watches.push(watchRetry(signals, CARPLAY, 'CarPlayManagerInst1', {
        projectedGuidanceActive: (v) => {
            probe('projectedGuidanceActive', v);
            const raw = v && typeof v === 'object' && 'value' in v ? v.value : v && typeof v === 'object' && 'projectedGuidanceActive' in v ? v.projectedGuidanceActive : v;
            carplay.active = raw === true || raw === 1 || raw === 'true' ? true : raw === false || raw === 0 || raw === 'false' ? false : null;
            if (carplay.active === false) carplay.eta = null;
            draw();
        },
    }, log, { pollMs: 15000, poll: () => ready }));
    settings.onChange(tick);
    app.on('shutdown', () => {
        stopped = true;
        clearInterval(timer); clearInterval(eventsTimer); clearTimeout(exampleTimer); close();
        if (!pending && leased) request('stop').catch(() => {});
        watches.forEach((w) => w.stop());
    });
    return {
        setExample,
        snapshot: () => ({ example, ready, data, shown, carplay: { active: carplay.active, eta: carplay.eta, age: carplay.at ? Date.now() - carplay.at : null } }),
    };
}

function start(ctx) {
    const { ui, settings, background, log } = ctx;
    const screen = createScreen({ settings, background });
    // the example never runs on behind a closed screen
    if (ui.onVisible) ui.onVisible((name, open) => { if (name === 'MAIN' && !open && background) background.setExample(false); });
    ['BTN_CLUSTER', 'BTN_HUD'].forEach((id) => { try { ctx.hideButton(id); } catch (e) { /* older kit */ } });
    ui.onClick('BTN_CLUSTER', () => settings.set('cluster', settings.get('cluster') === false));
    ui.onClick('BTN_HUD', () => settings.set('hud', settings.get('hud') === false));
    ctx.loop('MAIN', 2, async () => {
        try {
            const cv = ctx.canvas(1600, 520);
            if (cv.chrome) G.frame(cv, ctx.theme(), ['Bier Waze'], 0, []);
            screen.draw(cv);
            await ui.image('MAIN_GFX', cv);
        } catch (error) { log.error('draw: ' + (error && error.stack || error)); }
    });
}

mgu.run({ background, start });

module.exports = { PARTS };
