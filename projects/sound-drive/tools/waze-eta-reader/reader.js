'use strict';

const fs = require('fs');
const net = require('net');
const { execFile } = require('child_process');
const { model, readEta, readMetricTrip, readTurn, readSpeedLimit, readAlert, unreadable, hasWazeDock } = require('./ocr');
const { createCollector } = require('./collector');
const { createUnknowns } = require('./unknown');
// 0.5.0: a picture every 1.5 s, not every 4 (reading one takes a few ms on a PC): a turn or a limit needs two that
// agree, so it showed after 8 s and followed the road 4 s behind
// 0.5.2: every 0.5 s (a picture is grabbed and read in well under that on a PC; the app shows the rate it gets)
// 0.5.9: a picture every 0.3 s (was 0.5; Nathan: the turn distance hundreds of metres behind). Each picture reads what
// moves first (the turn card, alerts); the arrival card (every 3 s once the layout is known), the limit sign (every 2 s
// once one is known) and the crops of what cannot be read (every 10 s) are read less often, so a picture is quicker.
const INTERVAL = 300;
const ETA_EVERY = 3000, LIMIT_EVERY = 2000, UNREADABLE_EVERY = 10000;
const MAX_BACKOFF = 24000;
const CAPTURE_TIMEOUT = 4500;
const KEEP = 120000;
const TURN_KEEP = 6000;
const LEASE = 12000;
const LIMIT_KEEP = 8000;      // 0.5.8: was 5 s: two readings of the sign must agree within it, and a picture takes a while on the car
const ALERT_KEEP = 2500;      // 0.5.2: a Waze alert card (speed camera ...) with its distance
const TURN_MISSES = 4;        // frames in a row without the turn card before it goes
const LAYOUT_KEEP = 15000;
// 0.5.7: a screen the car has not reported (no CarPlay event yet, or no phone at all) is looked at slowly until a frame
// shows Waze; looking twice a second at a screen without CarPlay cost CPU for nothing
const UNKNOWN_INTERVAL = 3000;
const WAZE_SEEN_KEEP = 20000;    // 0.5.6: a frame without the arrival card still has the layout of the last one that had it
const FRAME = '/run/waze-eta-reader/frame.rgb';
const SOCKET = '/run/waze-eta-reader/control.sock';
const SIZES = [[1920, 720], [1280, 480], [1440, 540], [960, 360]];

function metres(distance) {
    const match = /^(\d+(?:[.,]\d+)?) (km|m|mi)$/.exec(distance);
    return match ? Number(match[1].replace(',', '.')) * { m: 1, km: 1000, mi: 1609.344 }[match[2]] : NaN;
}

function sameTrip(previous, current) {
    // The distance can change between good frames, particularly near arrival.
    return previous.layout === current.layout && previous.arrival === current.arrival &&
        previous.duration === current.duration &&
        (previous.distance === current.distance || Math.abs(metres(previous.distance) - metres(current.distance)) <= 300);
}

// 0.5.6: two apps ask at once (Bier Route and Bier Cockpit's Bier Cluster). Each has its own lease now: Bier Route's
// 'eta' (arrival only) no longer takes the turns away from Bier Cluster, and its 'stop' no longer wipes what Bier Cluster
// reads. 'bier' is Bier Cluster's one lease for everything (arrival, turns, limit, alerts).
function state(now) {
    const ends = { navigation: 0, maneuvers: 0, limit: 0, collect: 0, alert: 0, bier: 0 };
    let front = null, generation = 0, guidance = false;
    let last = null, candidate = null, code = 'idle';
    let lastTurn = null, candidateTurn = null, turnMisses = 0;
    let candidateLanes = '';
    const clearTurn = () => { lastTurn = candidateTurn = null; turnMisses = 0; candidateLanes = ''; };
    let lastAlert = null, candidateAlert = null;
    const clearAlert = () => { lastAlert = candidateAlert = null; };
    let lastLimit = null, candidateLimit = null;
    const clearLimit = () => { lastLimit = candidateLimit = null; };
    const leased = (channel) => now() < ends[channel] || (channel !== 'collect' && now() < ends.bier);
    const active = () => leased('navigation') || leased('limit') || leased('collect') || leased('alert');
    // 0.5.6: an unknown screen (no CarPlay screen event since the reader started: the event only comes on a change)
    // is looked at; before, it stopped after 45 s, so a reader started with CarPlay already showing read nothing more
    const canCapture = () => front !== false;
    return {
        start(channel = 'navigation', turns = true) {
            if (!active()) {
                generation++; last = null; candidate = null; code = 'waiting';
                clearTurn(); clearLimit(); clearAlert();
            }
            if (channel === 'limit' && !leased('limit')) clearLimit();
            if (channel === 'alert' && !leased('alert')) clearAlert();
            ends[channel] = now() + LEASE;
            if (channel === 'navigation' && turns) ends.maneuvers = now() + LEASE;
        },
        stop() {
            ends.navigation = 0; ends.maneuvers = 0;
            if (leased('navigation')) return;          // Bier Cluster still reads: keep what it reads
            last = candidate = null;
            clearTurn();
            if (!active()) { generation++; code = 'idle'; clearLimit(); clearAlert(); }
        },
        setFront(value) {
            if (value === front) return false;
            front = value; generation++; candidate = null; code = value ? 'waiting' : 'hidden';
            clearTurn(); clearLimit(); clearAlert();
            return true;
        },
        setGuidance(value) { guidance = value === true || value === 1; },
        screenKnown: () => front === true || guidance,
        captureToken() { return active() && canCapture() ? generation : null; },
        stopCollect() {
            ends.collect = 0;
            if (!active()) { generation++; code = 'idle'; last = candidate = null; clearTurn(); clearLimit(); clearAlert(); }
        },
        wantsAlert: () => leased('alert'),
        wantsCollect: () => leased('collect'),
        wantsLimit: () => leased('limit'),
        wantsManeuvers: () => leased('maneuvers'),
        result(token, value, reason, turn, limit, capturedAt = now(), alert = null) {
            if (!active() || !canCapture() || token !== generation) return;
            // 0.5.2: an alert card (speed camera ...) and its distance; two frames of the same kind, then it follows
            if (!leased('alert')) clearAlert();
            else if (alert) {
                const previous = candidateAlert;
                lastAlert = previous && previous.kind === alert.kind && capturedAt > previous.at && capturedAt - previous.at < ALERT_KEEP ?
                    { kind: alert.kind, distance: alert.distance, at: capturedAt, seen: capturedAt } : null;
                candidateAlert = { kind: alert.kind, at: capturedAt };
            }
            // 0.5.0: a frame without a sign (a bubble over it for a moment) does not take the limit away; it goes
            // by itself after LIMIT_KEEP, and a different value needs two frames as before
            if (!leased('limit')) clearLimit();
            else if (limit) {
                const previous = candidateLimit;
                // A late or conflicting frame cannot refresh a previous road sign.
                lastLimit = previous && previous.kmh === limit && capturedAt > previous.at && capturedAt - previous.at < LIMIT_KEEP ?
                    { kmh: limit, at: capturedAt, since: previous.at } : null;
                candidateLimit = { kmh: limit, at: capturedAt };
            }
            if (!leased('navigation')) return;
            // 0.5.2: a turn is read without the arrival card too (an alert card covers it), and a card missed for a
            // frame or two (a bubble over it) does not take the turn away: it takes TURN_MISSES frames in a row
            const maneuvers = leased('maneuvers');
            if (!maneuvers || !turn) {
                if (!maneuvers || ++turnMisses >= TURN_MISSES) clearTurn();
                else if (lastTurn && lastTurn.kind === 'lanes') lastTurn = null;
                else if (lastTurn) delete lastTurn.lanes;
            } else {
                const key = turn.kind + ':' + (turn.exit || '');
                const verified = lastTurn && lastTurn.kind === turn.kind && lastTurn.exit === turn.exit &&
                    now() - lastTurn.at < TURN_KEEP;
                const laneKey = turn.lanes ? JSON.stringify(turn.lanes) : '';
                // 0.6.0: a new turn right after the last one was passed (it was at 50 m or less), or a jump up of more
                // than 100 m (Waze worked out a new route), counts at once: no second picture to agree (Nathan: the
                // count ran on with the old distance while Waze already showed the new one)
                const was = lastTurn ? metres(lastTurn.distance) : NaN, next = metres(turn.distance);
                const quick = !verified && lastTurn && turn.kind !== 'other' && next >= 0 && (was <= 50 || next >= was + 100);
                if (candidateTurn === key || verified || quick) {
                    lastTurn = Object.assign({ at: now(), seen: capturedAt }, turn);
                    if (candidateTurn !== key || candidateLanes !== laneKey) delete lastTurn.lanes;
                    if (turn.kind === 'lanes' && !lastTurn.lanes) lastTurn = null;
                } else lastTurn = null;
                turnMisses = 0;
                candidateTurn = key;
                candidateLanes = laneKey;
            }
            const fresh = last && now() - last.at < KEEP;
            code = value ? (fresh && code === 'live' ? 'live' : 'confirming') : fresh ? 'live' : reason;
            // 0.5.6: a frame without the arrival card (a bubble, an alert card, the card mid-change) no longer throws
            // the candidate away: the next good frame within the lease still confirms it
            if (!value) return;
            // 0.5.7: when the arrival card was last seen at all, so a reader of the snapshot can tell a route that ended
            if (last) last.seen = capturedAt;
            const key = [value.arrival, value.duration, value.distance].join('|');
            if (candidate && capturedAt >= candidate.at && capturedAt - candidate.at <= LEASE && sameTrip(candidate.eta, value)) {
                last = { key, arrival: value.arrival, duration: value.duration, distance: value.distance,
                    layout: value.layout, at: now(), seen: capturedAt };
                code = 'live';
            }
            candidate = { eta: value, at: capturedAt };
        },
        snapshot() {
            if (!active()) return { code: 'idle', active: false };
            const age = last ? now() - last.at : Infinity;
            const limitAge = lastLimit ? now() - lastLimit.at : Infinity;
            return { code: canCapture() ? code : front === null ? 'no-screen-event' : 'hidden', active: true,
                eta: leased('navigation') && age >= 0 && age < KEEP ? last : null,
                limit: leased('limit') && canCapture() && limitAge >= 0 && limitAge < LIMIT_KEEP ? lastLimit : null,
                alert: leased('alert') && canCapture() && lastAlert && now() - lastAlert.at >= 0 && now() - lastAlert.at < ALERT_KEEP ? lastAlert : null,
                turn: leased('navigation') && leased('maneuvers') && canCapture() && lastTurn && now() - lastTurn.at < TURN_KEEP ? lastTurn : null };
        },
    };
}

function run() {
    const probe = state(Date.now);
    const collector = createCollector();
    const unknowns = createUnknowns();       // 0.5.3: small crops of what could not be read
    let templates;
    const interfaceInfo = {
        name: 'CarPlayManager', serviceId: 64353, version: { major: 0, minor: 5 },
        instances: { CarPlayManagerInst1: 128 }, methods: {},
        fields: { projectedGuidanceActive: { schema: { t: 'Bool' }, getter: { id: 2 }, event: { id: 32770, groups: [2] } } },
        events: { onScreenChange: { id: 32773, groups: [5],
            schema: { t: 'Enum', e: { PROJECTED: 0, NATIVE: 1 } } } },
        eventGroups: { fields: { '32770': [2] }, events: { '32773': [5] } },
    };
    let gateStatus = 'initializing', gate, gateEpoch = 0, guidanceDue = 0, bierUntil = 0;
    let knownLayout = null, knownLayoutAt = 0, wazeSeenAt = 0, etaAt = 0, limitAt = 0, limitKnown = false, unreadableAt = 0;
    function guidance(value) {
        probe.setGuidance(value && typeof value === 'object' ? value.projectedGuidanceActive : value);
        scheduleCapture();
    }
    function refreshGuidance() {
        if (!gate || !gate.getValue || Date.now() < guidanceDue) return;
        const proxy = gate, epoch = gateEpoch;
        guidanceDue = Date.now() + 12000;
        Promise.resolve().then(() => proxy.getValue('projectedGuidanceActive', 2500))
            .then(value => { if (gate === proxy && gateEpoch === epoch) guidance(value); }).catch(() => {});
    }
    async function connectGate() {
        let proxy;
        const screen = (value) => {
            if (gate !== proxy) return;
            const owner = value && typeof value === 'object' ? value.screenOwner : value;
            if ((owner === 0 || owner === 'PROJECTED') && probe.setFront(true)) {
                captureFailures = 0;
                nextCapture = 0;
            }
            if (owner === 1 || owner === 'NATIVE') probe.setFront(false);
            scheduleCapture();
        };
        try {
            proxy = await require('/usr/lib/someip.node').buildProxy(interfaceInfo, 'CarPlayManagerInst1');
            await proxy.init();
            gate = proxy;
            await proxy.subscribe({ name: 'onScreenChange', onReceive: screen });
            try {
                await proxy.subscribe({ name: 'projectedGuidanceActive',
                    onReceive: value => { if (gate === proxy) guidance(value); } });
            } catch (error) { console.warn('CarPlay guidance event: ' + error.message); }
            if (proxy.subscribeToAvailability) {
                try { await proxy.subscribeToAvailability((available) => {
                    if (gate !== proxy) return;
                    guidanceDue = 0;
                    if (available) refreshGuidance();
                    else { gateEpoch++; probe.setGuidance(false); probe.setFront(null); scheduleCapture(); }
                }); } catch (error) { console.warn('CarPlay availability: ' + error.message); }
            }
            gateStatus = 'ready';
            refreshGuidance();
        } catch (error) {
            gate = null;
            gateStatus = 'unavailable';
            console.warn('CarPlay: ' + error.message);
            if (proxy && proxy.shutdown) Promise.resolve().then(() => proxy.shutdown()).catch(() => {});
            setTimeout(connectGate, 10000);
        }
    }

    let capturing = false, timer = null, nextCapture = 0, captureFailures = 0;
    // 0.5.2: how fast it really looks, for the app's screen: the time between pictures, and a picture's grab and read
    const rate = { at: 0, every: 0, grab: 0, read: 0, noted(at, total, read) {
        const ema = (old, v) => (old ? Math.round(old * 0.7 + v * 0.3) : v);
        if (this.at) this.every = ema(this.every, at - this.at);
        this.at = at; this.grab = ema(this.grab, total - read); this.read = ema(this.read, read);
    } };
    let captureDetail = '';
    function clearFrame() { try { fs.unlinkSync(FRAME); } catch (error) {} }
    function scheduleCapture() {
        if (probe.captureToken() === null) {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            return;
        }
        if (capturing || timer !== null) return;
        timer = setTimeout(() => { timer = null; capture(); }, Math.max(0, nextCapture - Date.now()));
    }
    function failedCapture(token, detail, code = 'capture-failed') {
        captureDetail = detail;
        captureFailures++;
        // Do not keep a struggling compositor busy by starting another grab immediately.
        const delay = Math.min(MAX_BACKOFF, INTERVAL * Math.pow(2, Math.min(captureFailures, 3)));
        nextCapture = Date.now() + delay;
        probe.result(token, null, code);
    }
    function capture() {
        const token = probe.captureToken(), capturedAt = Date.now();
        if (capturing || token === null) return;
        capturing = true;
        const sure = probe.screenKnown() || capturedAt - wazeSeenAt < WAZE_SEEN_KEEP;
        nextCapture = capturedAt + (sure ? INTERVAL : UNKNOWN_INTERVAL);
        clearFrame();
        execFile('/usr/bin/winston-grabber', ['-s', 'center', '-n', '1', FRAME], { timeout: CAPTURE_TIMEOUT, killSignal: 'SIGKILL' }, (error) => {
            try {
                if (token !== probe.captureToken()) return;
                if (error) {
                    const detail = error.killed ? 'capture-timeout' : error.code === 'ENOENT' ? 'missing-capture-tool' :
                        Number.isInteger(error.code) ? 'exit:' + error.code : 'capture-start-failed';
                    failedCapture(token, detail);
                    return;
                }
                const size = fs.statSync(FRAME).size;
                const base = Math.sqrt(size / 96);
                const dims = SIZES.find(([w, h]) => w * h * 4 === size) ||
                    (Number.isInteger(base) && base >= 100 && base <= 320 ? [base * 8, base * 3] : null);
                captureDetail = dims ? dims.join(' × ') : size + ' bytes';
                if (!dims) { failedCapture(token, captureDetail, 'capture-format'); return; }
                const frame = fs.readFileSync(FRAME);
                if (!templates) templates = model([require('./eta-atlas.json')]);
                const readStart = Date.now();
                const layoutFresh = knownLayout && capturedAt - knownLayoutAt < LAYOUT_KEEP;
                const etaDue = !layoutFresh || capturedAt - etaAt >= ETA_EVERY;
                const eta = etaDue ? readEta(frame, dims[0], dims[1], templates) : null;
                if (etaDue) etaAt = capturedAt;
                // 0.5.2: an alert card covers the arrival card in the fullscreen layout: the layout is then told by the
                // alert, and the turn and the limit are read all the same
                const alert = probe.wantsAlert() ? readAlert(frame, dims[0], dims[1], templates) : null;
                let limit = null;
                // 0.5.8: Waze's own arrival or alert card on the picture says it is Waze as well as its dock icon does (the
                // dock check alone missed the sign whenever the icon looked different: limits read about 1 time in 50)
                const limitDue = !limitKnown || capturedAt - limitAt >= LIMIT_EVERY;
                const dock = limitDue && probe.wantsLimit() && (!!eta || !!alert || hasWazeDock(frame, dims[0], dims[1]));
                let layout = eta ? eta.layout : alert ? 'fullscreen' :
                    (!layoutFresh && (dock || probe.wantsManeuvers()) && readMetricTrip(frame, dims[0], dims[1], templates) ? 'fullscreen' : null);
                if (layout) { knownLayout = layout; knownLayoutAt = capturedAt; }
                else if (knownLayout && capturedAt - knownLayoutAt < LAYOUT_KEEP) layout = knownLayout;
                if (dock && layout && (!eta || / (m|km)$/.test(eta.distance))) limit = readSpeedLimit(frame, dims[0], dims[1], templates, layout);
                // 0.5.4: with no route (no arrival card, no alert) the layout is unknown, but the sign is still on the map:
                // try the sign's place in both layouts (the ring and the digits must both fit, so a wrong guess reads nothing)
                else if (dock && !layout && probe.wantsLimit()) {
                    limit = readSpeedLimit(frame, dims[0], dims[1], templates, 'dashboard') ||
                        readSpeedLimit(frame, dims[0], dims[1], templates, 'fullscreen');
                }
                // 0.5.6: no layout known at all: the turn card is looked for in both (each card has its own place and shape)
                if (dock) { limitAt = capturedAt; limitKnown = limit !== null; }
                if (eta || alert || dock || layout) wazeSeenAt = capturedAt;
                const turn = !probe.wantsManeuvers() ? null : layout ? readTurn(frame, dims[0], dims[1], templates, layout) :
                    (readTurn(frame, dims[0], dims[1], templates, 'dashboard') || readTurn(frame, dims[0], dims[1], templates, 'fullscreen'));
                captureFailures = 0;
                rate.noted(capturedAt, Date.now() - capturedAt, Date.now() - readStart);
                if (dims[0] === 1920 && dims[1] === 720 && capturedAt - unreadableAt >= UNREADABLE_EVERY) {
                    unreadableAt = capturedAt;
                    const missed = unreadable(frame, dims[0], dims[1], layout, { wantsLimit: dock, limit, wantsAlert: probe.wantsAlert(), alert, turn });
                    if (missed.length) unknowns.offer(frame, dims[0], missed);
                }
                probe.result(token, eta, 'no-eta', turn, limit, capturedAt, alert);
                // 0.4.0: frames kept for calibration, only with the switch on (collector.js)
                if (probe.wantsCollect() && dims[0] === 1920 && dims[1] === 720) collector.offer(frame, !!eta);
            } catch (err) {
                console.warn('ETA read: ' + err.message);
                failedCapture(token, err.code === 'ENOENT' ? 'no-frame' : 'unreadable-frame');
            } finally { clearFrame(); capturing = false; scheduleCapture(); }
        });
    }
    // Only fixed operations. No file paths or arbitrary commands from clients.
    const server = net.createServer((socket) => {
        let input = '';
        socket.setTimeout(1500, () => socket.destroy());
        socket.on('error', () => socket.destroy());
        socket.on('data', (data) => {
            input += data.toString('utf8');
            if (input.length > 8) { socket.destroy(); return; }
            if (!input.endsWith('\n')) return;
            socket.pause();
            const command = input.slice(0, -1);
            if (command === 'start' || command === 'eta') {
                if (!probe.snapshot().active) captureDetail = '';
                probe.start('navigation', command === 'start');
            }
            else if (command === 'stop') probe.stop();
            else if (command === 'limit') probe.start('limit');
            else if (command === 'alert') probe.start('alert');
            else if (command === 'bier') {      // 0.5.4: Bier Cluster is drawing the cluster; 0.5.6: and reads all of it
                if (!probe.snapshot().active) captureDetail = '';
                bierUntil = Date.now() + 6000;
                probe.start('bier');
            }
            else if (command === 'collect') probe.start('collect');
            else if (command === 'cstop') probe.stopCollect();
            else if (command === 'cclear') collector.clear();
            else if (command === 'uclear') unknowns.clear();
            else if (command !== 'get' && command !== 'cstat' && command !== 'ustat') { socket.destroy(); return; }
            // 'cstat', 'collect', 'cstop', 'cclear' answer with what is kept; the others as before
            if (command[0] === 'c') { socket.end(JSON.stringify({ frames: collector.status() }) + '\n'); }
            else socket.end(JSON.stringify(Object.assign(probe.snapshot(), { gateStatus, captureDetail,
                pace: { everyMs: rate.every, grabMs: rate.grab, readMs: rate.read }, unknown: unknowns.status().count, bier: Date.now() < bierUntil })) + '\n');
            if (command === 'start' || command === 'eta' || command === 'limit' || command === 'collect' || command === 'alert' || command === 'bier') refreshGuidance();
            scheduleCapture();
        });
    });
    try { fs.unlinkSync(SOCKET); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    server.maxConnections = 8;
    server.listen(SOCKET, () => {
        const entry = fs.readFileSync('/etc/group', 'utf8').split('\n')
            .find((row) => row.split(':')[0] === 'tm_oap_app');
        if (!entry) throw new Error('OAP application group is missing');
        fs.chownSync(SOCKET, 0, Number(entry.split(':')[2]));
        fs.chmodSync(SOCKET, 0o660);
    });
    connectGate();
}

if (require.main === module) run();
module.exports = { state, KEEP, LEASE };
