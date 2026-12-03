'use strict';

const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const { conditionOf } = require('./kit/car');
const { Diag, replyTo } = require('./kit/diag');
const FS = require('./kit/fullscreen');
const UI = require('./kit/bierui');
const G = require('./kit/gauges');
const { createComfort, seatPlan } = require('./comfort');
const { driverDoorOpen } = require('./easy_exit');
const { MOTORS } = require('./seat_mover');
const seatView = require('./seat_view');

function background(ctx) {
    const { app, settings, signals, log, dataDir } = ctx;
    const powerFile = path.join(dataDir, 'observed-power-state');
    const memoryFile = path.join(dataDir, 'seat-memory.json');
    let diag = null, stopped = false, speedWatch = null, readingSpeed = false;
    const watches = [];
    const comfort = createComfort({
        settings, log, replyTo,
        makeDiag: async () => { if (!diag) diag = await new Diag(signals, log).init(); diag.quiet = true; return diag; },
        marker: {
            load() { try { return fs.readFileSync(powerFile, 'utf8') === 'off'; } catch (e) { return false; } },
            save(armed) { mgu.Settings.writeWhole(powerFile, armed ? 'off' : 'consumed'); },
        },
        memory: {
            load() { try { return JSON.parse(fs.readFileSync(memoryFile, 'utf8')); } catch (e) { return {}; } },
            save(m) { mgu.Settings.writeWhole(memoryFile, JSON.stringify(m)); },
        },
    });

    function watch(name, field, handler) {
        return signals.watch(name, '1', { [field]: handler }, log).then((watcher) => {
            if (stopped) watcher.shutdown();
            else watches.push(watcher);
            return watcher;
        }).catch((err) => log.warn(name + ': ' + err));
    }
    watch('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', (value) => {
        const raw = value && value.statusConditionVehicle;
        comfort.observeCondition(conditionOf(typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw));
    });
    const readTemp = (value) => comfort.observeTemperature(value && value.temperatureExterior);
    let tempWatch = null, readingTemp = false;
    watch('de.bmw.infrastructure.EnvironmentalInformation', 'ExteriorTemperature', readTemp).then((w) => { tempWatch = w; });
    const readSpeed = (value) => comfort.observeSpeed(value && value.speedVehicleCentreOfGravity);
    watch('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', readSpeed).then((w) => { speedWatch = w; });
    // 0.5.6: the selector: P counts as standing still
    watch('de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', (v) => comfort.observeGear(v && v.statusActualStageDrive));
    // 0.5.0: easy exit: the driver's door and the brake
    watch('de.bmw.body.DoorsWindowsRoofMirrors', 'CentralLockingSystemAndPanelStatus', (v) => comfort.observeDoor(driverDoorOpen(v)));
    watch('de.bmw.chassis.VehicleStabilizationManagement', 'StabilizationManagement', (v) => comfort.observeBrake(v && v.statusBrakingDriver));
    settings.onChange((key) => {
        if (key === 'easyExit' && settings.get('easyExit') === true) comfort.ensure();
        comfort.settingsChanged(key);
    });

    const timer = setInterval(() => {
        if (comfort.needsSpeed() && speedWatch && speedWatch.proxy && !readingSpeed) {
            readingSpeed = true;
            speedWatch.proxy.getValue('statusCarSpeed2', 2000).then(readSpeed).catch(() => {}).then(() => { readingSpeed = false; });
        }
        // 0.5.1: the outside temperature is only sent when it changes: asked for while the cold-start rule waits
        if (comfort.needsTemperature() && tempWatch && tempWatch.proxy && !readingTemp) {
            readingTemp = true;
            tempWatch.proxy.getValue('ExteriorTemperature', 2000).then(readTemp).catch(() => {}).then(() => { readingTemp = false; });
        }
        comfort.tick().catch((e) => log.warn('comfort: ' + (e && e.message || e)));
    }, 250);
    app.on('shutdown', () => {
        stopped = true;
        clearInterval(timer);
        comfort.stop();
        watches.forEach((watcher) => watcher.shutdown());
        if (diag && diag.p && diag.p.shutdown) setTimeout(() => diag.p.shutdown(), 1500);   // after the STOPs have gone
    });
    return comfort;
}

// ---- the screen (Bier style, kit/bierui.js) ----
const W = 1600, H = 520;
const TEMP_MIN = -5, TEMP_MAX = 15;
const SEATS = [['driver', 'Driver'], ['passenger', 'Passenger']];
const BAR = ['BTN_AUTO', 'BTN_DRIVER', 'BTN_PASSENGER', 'BTN_COLDER', 'BTN_WARMER', 'BTN_LEVEL'];
const TAP_PULSE_MS = 400;          // where the screen takes no hold (no onTouch): a tap moves this long

function actions(settings) {
    const set = (key, value) => { if (settings.get(key) !== value) settings.set(key, value); };
    const clampT = (v) => Math.max(TEMP_MIN, Math.min(TEMP_MAX, v));
    return {
        auto: () => set('auto', settings.get('auto') !== true),
        seat: (side) => set(side, settings.get(side) !== true),
        threshold: (side, step) => set(side === 'passenger' ? 'passengerThreshold' : 'threshold', clampT(seatPlan(settings, side).threshold + step)),
        level: (side, level) => set(side === 'passenger' ? 'passengerLevel' : 'level', level),
        follow: () => { set('passengerThreshold', null); set('passengerLevel', 0); },
        follows: () => (settings.get('passengerThreshold') === null || settings.get('passengerThreshold') === undefined) && !settings.get('passengerLevel'),
        minutes: (step) => {
            const opts = [5, 10, 15, 20, 30, 45, 60], cur = Number(settings.get('autoMinutes')) || 15;
            const i = Math.max(0, opts.indexOf(cur));
            set('autoMinutes', opts[Math.max(0, Math.min(opts.length - 1, i + step))]);
        },
        exit: () => set('easyExit', settings.get('easyExit') !== true),
        exitCm: (step) => {
            const opts = [3, 5, 8, 10, 15], cur = Number(settings.get('easyExitCm')) || 5;
            const i = Math.max(0, opts.indexOf(cur));
            set('easyExitCm', opts[Math.max(0, Math.min(opts.length - 1, i + step))]);
        },
    };
}

// rail icons
function moveIcon(cv, cx, cy, c) {
    cv.line(cx - 10, cy - 14, cx - 5, cy + 4, 4, c); cv.line(cx - 5, cy + 4, cx + 12, cy + 4, 4, c); cv.line(cx - 5, cy + 4, cx - 8, cy + 16, 4, c);
    cv.line(cx + 6, cy - 10, cx + 16, cy - 10, 3, c); cv.quad([[cx + 18, cy - 10], [cx + 12, cy - 15], [cx + 12, cy - 15], [cx + 12, cy - 5]], c);
}
function heatIcon(cv, cx, cy, c) { [-8, 0, 8].forEach((o) => { cv.line(cx + o, cy + 12, cx + o - 4, cy, 3, c); cv.line(cx + o - 4, cy, cx + o, cy - 12, 3, c); }); }
function coldIcon(cv, cx, cy, c) { for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; cv.line(cx - 14 * Math.cos(a), cy - 14 * Math.sin(a), cx + 14 * Math.cos(a), cy + 14 * Math.sin(a), 3, c); } }
function exitIcon(cv, cx, cy, c) { cv.line(cx - 12, cy - 14, cx - 12, cy + 14, 4, c); cv.line(cx - 12, cy - 14, cx + 4, cy - 14, 4, c); cv.line(cx - 12, cy + 14, cx + 4, cy + 14, 4, c); cv.line(cx - 2, cy, cx + 16, cy, 4, c); cv.quad([[cx + 18, cy], [cx + 10, cy - 7], [cx + 10, cy - 7], [cx + 10, cy + 7]], c); }
function checkIcon(cv, cx, cy, c) { [-9, 0, 9].forEach((o) => { cv.circle(cx - 11, cy + o, 2.6, c); cv.line(cx - 5, cy + o, cx + 14, cy + o, 3, c); }); }

function start(ctx) {
    const { ui, settings, log, background } = ctx;
    const comfort = background;
    const act = actions(settings);
    let page = 'move', side = 'driver', note = '';
    let holdRects = [], holding = null;
    const snapshot = () => (comfort ? comfort.snapshot() : null);

    /** Starts a hold on a motor button; the finger's release (or the page going) ends it. */
    function press(s, m, dir, pulse) {
        if (!comfort || holding) return;
        holding = { side: s, m, dir };
        note = 'moving...';
        comfort.hold(s, m, dir).then((why) => { note = why === 'released' ? '' : 'stopped: ' + why; holding = null; });
        if (pulse) setTimeout(() => comfort.release(s), TAP_PULSE_MS);
    }
    function releaseAll() { if (comfort) { comfort.release('driver'); comfort.release('passenger'); } }

    // hold to move: the whole gesture is ours when it starts on a motor button (kit/fullscreen.js drag)
    // a round button takes a touch within its circle (and a little around it, a finger is not a point)
    const inside = (q, x, y) => Math.hypot(x - (q.x + q.w / 2), y - (q.y + q.h / 2)) <= q.w / 2 + 8;
    const canHold = FS.drag(ctx, (x, y) => holdRects.some((r) => inside(r, x, y)), (phase, x, y) => {
        const r = holdRects.find((q) => inside(q, x, y));
        if (phase === 1 && r) press(r.side, r.m, r.dir, false);
        else if (phase === 2 && holding && (!r || r.m !== holding.m || r.dir !== holding.dir)) releaseAll();   // slid off the button
        else if (phase === 3) releaseAll();
    });

    function goPage(p) { if (p !== page) { releaseAll(); page = p; note = ''; } }

    function drawMove(cv, x0, top, right, bottom, st) {
        const seat = st[side];
        UI.choice(cv, 'side', x0, top, 420, SEATS.map((s) => [s[0], s[1]]), side, (s) => { releaseAll(); side = s; note = ''; });
        UI.button(cv, 'stop', right - 220, top, 220, 52, 'STOP', () => { if (comfort) comfort.stopAll('STOP pressed'); }, true);
        if (!seat.checked || !seat.ok) {
            UI.card(cv, x0, top + 70, right - x0, bottom - top - 70);
            UI.text(cv, seat.checked ? 'This seat cannot be moved: ' + seat.reason : 'Checking the seat module...', x0 + 32, top + 120, 24, UI.C.text, { bold: true });
            UI.text(cv, 'Standing still only. See the Check page for what the seat module answered.', x0 + 32, top + 154, 18, UI.C.dim);
            UI.button(cv, 'probe', x0 + 32, top + 180, 260, 52, 'Check again', () => comfort && comfort.probe(true));
            if (comfort && !seat.checked) comfort.probe(false);
            return;
        }
        // 0.5.2: the seat itself, with round arrow buttons next to the part each one moves (seat_view.js)
        const listW = 760, y0 = top + 70;
        UI.card(cv, x0, y0, listW, bottom - y0);
        holdRects = [];
        const held = holding && holding.side === side ? holding : null;
        // 0.6.0: the seat as a picture (seat_art.js), the part that moves lit blue; the buttons in two named groups
        const label = (t, lx, ly) => UI.text(cv, t, lx, ly, 15, UI.C.dim, { align: 'center' });
        seatView.drawSeat(cv, x0, y0, seat.motors, held, label).forEach((b) => {
            if (!b.usable) return;
            if (canHold) holdRects.push({ x: b.x, y: b.y, w: b.w, h: b.h, side, m: b.m, dir: b.dir, name: b.name });
            else UI.tap(cv, 'mv_' + b.m + '_' + b.dir, b.x, b.y, b.w, b.h, () => press(side, b.m, b.dir, true), b.w / 2);
        });
        UI.text(cv, side === 'driver' ? 'Driver' : 'Passenger', x0 + 24, y0 + 36, 22, UI.C.text, { bold: true });
        if (held) UI.text(cv, (seatView.BUTTONS.find((b) => b.m === held.m && b.dir === held.dir) || {}).name || '',
            x0 + 760 / 2, y0 + 34, 18, UI.C.accent, { bold: true, align: 'center' });
        // memories
        const mx = x0 + listW + 20, mw = right - mx;
        UI.card(cv, mx, y0, mw, bottom - y0);
        UI.text(cv, 'Memories', mx + 28, y0 + 40, 24, UI.C.text, { bold: true });
        UI.text(cv, canHold ? 'Hold a button to move; let go to stop.' : 'Each tap moves a little.', mx + 28, y0 + 66, 17, UI.C.dim);
        for (let i = 0; i < 3; i++) {
            const y = y0 + 82 + i * 58, has = seat.slots[i];
            UI.button(cv, 'recall_' + i, mx + 28, y, (mw - 76) / 2, 48, has ? 'Go to ' + (i + 1) : '- ' + (i + 1) + ' -',
                () => { if (comfort && has) { note = 'going to ' + (i + 1) + '...'; comfort.recallSlot(side, i).then((why) => { note = why === 'done' ? 'at memory ' + (i + 1) : 'stopped: ' + why; }); } }, has);
            UI.button(cv, 'save_' + i, mx + 48 + (mw - 76) / 2, y, (mw - 76) / 2, 48, 'Save ' + (i + 1),
                () => { if (comfort) comfort.saveSlot(side, i).then((ok) => { note = ok ? 'saved as ' + (i + 1) : 'could not save'; }); });
        }
        const line = note || seat.lastStop && 'last stop: ' + seat.lastStop || (st.standstill ? 'Standing still: moves allowed' : 'Moves only standing still');
        UI.text(cv, UI.fit(cv, line, 18, right - 240 - (x0 + 440) - 20, UI.M), x0 + 440, top + 33, 18, note ? UI.C.amber : UI.C.dim);
    }

    function drawHeat(cv, x0, top, right, bottom, st) {
        const w = (right - x0 - 20) / 2;
        SEATS.forEach(([s, name], i) => {
            const x = x0 + i * (w + 20), seat = st[s];
            UI.card(cv, x, top, w, bottom - top);
            UI.text(cv, name, x + 28, top + 44, 28, UI.C.text, { bold: true });
            UI.text(cv, 'Heat now (until the car is switched off)', x + 28, top + 90, 18, UI.C.dim);
            UI.choice(cv, 'now_' + s, x + 28, top + 104, w - 56, [[0, 'Off'], [1, '1'], [2, '2'], [3, '3']], seat.heat,
                (l) => { if (comfort) comfort.heatNow(s, l).then((why) => { if (why) note = why; }); });
            UI.text(cv, UI.fit(cv, seat.heatStatus || (st.ready ? '-' : 'Only in READY'), 19, w - 56, UI.M), x + 28, top + 196, 19);
            UI.text(cv, 'The car\'s own button still works: Bier Comfort then leaves that seat to it.', x + 28, top + 232, 16, UI.C.faint);
        });
        if (note) UI.text(cv, note, x0, bottom + 30, 17, UI.C.amber);
    }

    function drawCold(cv, x0, top, right, bottom, st) {
        const w = (right - x0 - 20) / 2;
        SEATS.forEach(([s, name], i) => {
            const x = x0 + i * (w + 20), on = settings.get(s) === true, plan = seatPlan(settings, s);
            UI.card(cv, x, top, w, bottom - top);
            UI.text(cv, name, x + 28, top + 44, 28, UI.C.text, { bold: true });
            UI.toggle(cv, 'seat_' + s, x + w - 148, top + 14, on ? 'On' : 'Off', on, () => act.seat(s));
            UI.text(cv, 'Heat when it is colder than', x + 28, top + 92, 18, UI.C.dim);
            UI.stepper(cv, 'temp_' + s, x + 28, top + 104, w - 56, plan.threshold + ' °C', () => act.threshold(s, -1), () => act.threshold(s, 1));
            UI.text(cv, 'Level', x + 28, top + 190, 18, UI.C.dim);
            UI.choice(cv, 'level_' + s, x + 28, top + 202, w - 56, [[1, '1'], [2, '2'], [3, '3']], plan.level, (l) => act.level(s, l));
            if (s === 'passenger') {
                if (act.follows()) UI.text(cv, 'Same as the driver', x + w - 28, top + 190, 18, UI.C.accent, { align: 'right' });
                else UI.button(cv, 'follow', x + w - 268, top + 164, 240, 34, 'Same as the driver', act.follow);
            }
            if (s === 'driver') UI.stepper(cv, 'minutes', x + 28, top + 272, w - 56, 'for ' + (Number(settings.get('autoMinutes')) || 15) + ' min',
                () => act.minutes(-1), () => act.minutes(1));
            else UI.text(cv, UI.fit(cv, st.coldResult, 18, w - 56, UI.M), x + 28, top + 306, 18, UI.C.dim);
        });
    }

    function drawExit(cv, x0, top, right, bottom, st) {
        UI.card(cv, x0, top, right - x0, bottom - top);
        const on = settings.get('easyExit') === true;
        if (comfort && comfort.watchBrake) comfort.watchBrake();
        UI.toggle(cv, 'exit_on', x0 + 28, top + 22, 'Easy exit (driver)', on, act.exit);
        UI.text(cv, 'Door open after driving: the seat goes back.  Brake (or start): it comes back.', x0 + 28, top + 116, 22, UI.C.text, { bold: true });
        UI.text(cv, 'No need to press START-STOP. Only standing still. Look behind the seat first. Moved by hand: it stays.', x0 + 28, top + 148, 18, UI.C.dim);
        UI.text(cv, 'How far back (about)', x0 + 28, top + 196, 18, UI.C.dim);
        UI.stepper(cv, 'exit_cm', x0 + 28, top + 208, 420, (Number(settings.get('easyExitCm')) || 5) + ' cm', () => act.exitCm(-1), () => act.exitCm(1));
        const door = st.exit.door === true ? 'open' : st.exit.door === false ? 'closed' : 'not known yet';
        UI.text(cv, UI.fit(cv, 'Driver door: ' + door + '   Brake: ' + (st.exit.brake || 'not seen') + '     ' + (st.exit.status || ''), 19, right - x0 - 56, UI.M), x0 + 28, bottom - 22, 19);
    }

    function drawCheck(cv, x0, top, right, bottom, st) {
        UI.card(cv, x0, top, right - x0, bottom - top);
        UI.button(cv, 'probe_all', right - 290, top + 18, 260, 52, 'Check again', () => comfort && comfort.probe(true));
        SEATS.forEach(([s, name], i) => {
            const seat = st[s], y = top + 50 + i * 76;
            const motors = seat.motors.map((x) => MOTORS[x.m].key + (x.usable ? ' ok' : x.fitted === false || x.why === 'not fitted' ? ' -' : ' ' + x.why)).join(', ');
            UI.text(cv, name, x0 + 32, y, 22, UI.C.text, { bold: true });
            UI.text(cv, UI.fit(cv, seat.checked ? (seat.ok ? 'Seat module answered' : seat.reason) : 'not checked yet', 19, right - x0 - 400, UI.M), x0 + 200, y, 19);
            UI.text(cv, UI.fit(cv, motors || '-', 16, right - x0 - 240, UI.M), x0 + 200, y + 26, 16, UI.C.dim);
        });
        const rows = Object.keys(st.answers).slice(-6);
        UI.text(cv, rows.length ? 'What the seat modules answered last:' : (st.linkError || 'No answers yet.'), x0 + 32, top + 214, 16, UI.C.dim);
        rows.forEach((k, i) => UI.text(cv, UI.fit(cv, k + ': ' + st.answers[k], 15, right - x0 - 64, UI.M), x0 + 32, top + 236 + i * 20, 15, UI.C.dim));
    }

    function draw(cv) {
        const area = UI.area(cv), full = H + (cv.extra || 0);
        cv.fillRect(0, 0, W, full, UI.C.bg);
        const st = snapshot();
        const x0 = UI.rail(cv, area, [['move', 'Move', moveIcon], ['heat', 'Heat', heatIcon], ['cold', 'Cold start', coldIcon],
            ['exit', 'Exit', exitIcon], ['check', 'Check', checkIcon]], page, goPage, 80);
        if (!st) { UI.text(cv, 'Bier Comfort is starting...', x0, area.y + 60, 24); return; }
        UI.toggle(cv, 'tg_auto', x0, area.y, 'Heat at a cold start', settings.get('auto') === true, act.auto);
        const top = area.y + 70, bottom = area.bottom - 58, right = area.right;
        if (page !== 'move') holdRects = [];
        if (page === 'move') drawMove(cv, x0, top, right, bottom, st);
        else if (page === 'heat') drawHeat(cv, x0, top, right, bottom, st);
        else if (page === 'cold') drawCold(cv, x0, top, right, bottom, st);
        else if (page === 'exit') drawExit(cv, x0, top, right, bottom, st);
        else drawCheck(cv, x0, top, right, bottom, st);
        const dot = (ok) => (ok ? UI.C.green : UI.C.amber);
        UI.chips(cv, x0, area.bottom - 46, right, [
            ['Outside', dot(st.outdoor !== null), st.outdoor === null ? '-' : st.outdoor + ' °C'],
            ['Car', dot(st.standstill), (st.standstill ? 'standing still' : 'moving or unknown') + (st.gear ? ' · ' + st.gear : '')],
            ['Seats', dot(st.driver.ok || st.passenger.ok), st.driver.ok || st.passenger.ok ? 'module answered' : 'not checked'],
        ]);
    }

    // the bar buttons: heating at a cold start, where the screen takes no touch
    BAR.forEach((id) => { try { ctx.hideButton(id); } catch (e) { /* older kit */ } });
    ui.onClick('BTN_AUTO', act.auto);
    ui.onClick('BTN_DRIVER', () => act.seat('driver'));
    ui.onClick('BTN_PASSENGER', () => act.seat('passenger'));
    ui.onClick('BTN_COLDER', () => act.threshold('driver', -1));
    ui.onClick('BTN_WARMER', () => act.threshold('driver', 1));
    ui.onClick('BTN_LEVEL', () => act.level('driver', seatPlan(settings, 'driver').level % 3 + 1));

    ctx.loop('MAIN', 8, async () => {
        try {
            const cv = ctx.canvas(W, H);
            if (cv.chrome) G.frame(cv, ctx.theme(), ['Bier Comfort'], 0, []);
            draw(cv);
            await ui.image('MAIN_GFX', cv);
        } catch (e) { log.error('draw: ' + (e && e.stack || e)); }
    });
}

mgu.run({ background, start });
