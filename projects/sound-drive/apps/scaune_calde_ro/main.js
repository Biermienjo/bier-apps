'use strict';

const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const { conditionOf } = require('./kit/car');
const { Diag, replyTo } = require('./kit/diag');
const { createBdc, CONFIRM_GAP_MS } = require('./bdc');
const { createService, seatPlan, MESSAGES } = require('./service');
const UI = require('./kit/bierui');
const G = require('./kit/gauges');

function background(ctx) {
    const { app, settings, signals, log, dataDir } = ctx;
    const file = path.join(dataDir, 'observed-power-state');
    const marker = {
        load() {
            try { return fs.readFileSync(file, 'utf8') === 'off'; }
            catch (err) { return false; }
        },
        save(armed) { mgu.Settings.writeWhole(file, armed ? 'off' : 'consumed'); },
    };
    let diag, stopped = false, speedWatch, readingSpeed = false;
    const watches = [];
    let service = null;
    service = createService(settings, marker, async () => {
        if (!diag) diag = await new Diag(signals, log).init();
        if (!diag.p) throw new Error('Modulul de diagnoză nu a răspuns');
        return createBdc(diag, replyTo, Date.now, (what, answer) => {
            log.info('car answered, ' + what + ': ' + answer);
            service.heard(what, answer);
        });
    }, Date.now, CONFIRM_GAP_MS);

    function watch(name, field, handler) {
        return signals.watch(name, '1', { [field]: handler }, log).then((watcher) => {
            if (stopped) watcher.shutdown();
            else watches.push(watcher);
            return watcher;
        }).catch((err) => log.warn(name + ': ' + err));
    }
    watch('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition',
        (value) => {
            const raw = value && value.statusConditionVehicle;
            service.observeCondition(conditionOf(typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw));
        });
    watch('de.bmw.infrastructure.EnvironmentalInformation', 'ExteriorTemperature',
        (value) => service.observeTemperature(value && value.temperatureExterior));
    const readSpeed = (value) => service.observeSpeed(value && value.speedVehicleCentreOfGravity);
    watch('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', readSpeed)
        .then((watcher) => { speedWatch = watcher; });
    settings.onChange(key => { if (key !== 'menuLanguage') service.cancel(); });
    const timer = setInterval(() => {
        if (service.needsSpeed() && speedWatch && speedWatch.proxy && !readingSpeed) {
            readingSpeed = true;
            speedWatch.proxy.getValue('statusCarSpeed2', 2000).then(readSpeed).catch(() => {})
                .then(() => { readingSpeed = false; });
        }
        service.tick();
    }, 1000);
    app.on('shutdown', () => {
        stopped = true;
        clearInterval(timer);
        service.stop();
        watches.forEach((watcher) => watcher.shutdown());
        if (diag && diag.p && diag.p.shutdown) diag.p.shutdown();
    });
    return service;
}

// 0.3.0: the screen in the Bier style (kit/bierui.js, as Bier View)
const W = 1600, H = 520;
const TEMP_MIN = -5, TEMP_MAX = 15;
const SEATS = [['driver', 'Driver'], ['passenger', 'Passenger']];
const DOT = { on: UI.C.green, wait: UI.C.amber, off: UI.C.grey };
const BAR = ['BTN_AUTO', 'BTN_DRIVER', 'BTN_PASSENGER', 'BTN_COLDER', 'BTN_WARMER', 'BTN_LEVEL'];

/** The screen's actions on the settings (also what the bar buttons do where the screen takes no touch). */
function actions(settings) {
    const set = (key, value) => { if (settings.get(key) !== value) settings.set(key, value); };
    const clampT = (v) => Math.max(TEMP_MIN, Math.min(TEMP_MAX, v));
    return {
        auto: () => set('auto', settings.get('auto') !== true),
        seat: (side) => set(side, settings.get(side) !== true),
        threshold: (side, step) => set(side === 'passenger' ? 'passengerThreshold' : 'threshold',
            clampT(seatPlan(settings, side).threshold + step)),
        level: (side, level) => set(side === 'passenger' ? 'passengerLevel' : 'level', level),
        follow: () => { set('passengerThreshold', null); set('passengerLevel', 0); },
        follows: () => (settings.get('passengerThreshold') === null || settings.get('passengerThreshold') === undefined) &&
            !settings.get('passengerLevel'),
    };
}

function seatIcon(cv, cx, cy, color) {
    cv.line(cx - 10, cy - 15, cx - 5, cy + 4, 4, color);
    cv.line(cx - 5, cy + 4, cx + 12, cy + 4, 4, color);
    cv.line(cx - 5, cy + 4, cx - 8, cy + 16, 4, color);
}
function testIcon(cv, cx, cy, color) {
    cv.quad([[cx - 9, cy - 14], [cx + 14, cy], [cx + 14, cy], [cx - 9, cy + 14]], color);
}
/** The Test page: one seat now, at level 1-3. */
function drawTest(cv, x, top, w, bottom, state, level, pick, start, english) {
    UI.card(cv, x, top, w, bottom - top);
    UI.text(cv, 'Heat one seat now, to test', x + 32, top + 40, 26, UI.C.text, { bold: true });
    UI.text(cv, 'Standing still, in READY. No cold start or temperature needed. The checks on the car stay.', x + 32, top + 68, 17, UI.C.dim);
    UI.text(cv, 'Level', x + 32, top + 100, 17, UI.C.dim);
    UI.choice(cv, 'test_level', x + 32, top + 110, 420, [[1, '1'], [2, '2'], [3, '3']], level, pick);
    UI.button(cv, 'test_driver', x + 482, top + 110, 250, 52, 'Heat driver now', () => start('driver'));
    UI.button(cv, 'test_passenger', x + 746, top + 110, 250, 52, 'Heat passenger now', () => start('passenger'));
    const now = english(state.result) + (state.running && state.waitSec ? '  (' + state.waitSec + ' s)' : '');
    UI.text(cv, UI.fit(cv, now, 24, w - 64, UI.B), x + 32, top + 196, 23, UI.C.text, { bold: true });
    UI.text(cv, UI.fit(cv, 'Driver: ' + (state.driver ? english(state.driver) : '-') + '     Passenger: ' + (state.passenger ? english(state.passenger) : '-'), 19, w - 64, UI.M),
        x + 32, top + 224, 18);
    const rows = Object.keys(state.answers || {}).slice(-3);
    UI.text(cv, rows.length ? 'What the car answered:' : 'Switch the heating off with the car\'s own button.', x + 32, top + 256, 16, UI.C.dim);
    rows.forEach((k, i) => UI.text(cv, UI.fit(cv, k + ': ' + state.answers[k], 16, w - 64, UI.M), x + 32, top + 278 + i * 20, 16, UI.C.dim));
}
function listIcon(cv, cx, cy, color) {
    [-9, 0, 9].forEach((o) => { cv.circle(cx - 11, cy + o, 2.6, color); cv.line(cx - 5, cy + o, cx + 14, cy + o, 3, color); });
}

function drawSeat(cv, x, y, w, h, side, name, settings, act, line) {
    const on = settings.get(side) === true, plan = seatPlan(settings, side);
    UI.card(cv, x, y, w, h);
    UI.text(cv, name, x + 28, y + 44, 28, UI.C.text, { bold: true });
    UI.toggle(cv, 'seat_' + side, x + w - 148, y + 14, on ? 'On' : 'Off', on, () => act.seat(side));
    UI.text(cv, 'Heat when it is colder than', x + 28, y + 98, 18, UI.C.dim);
    UI.stepper(cv, 'temp_' + side, x + 28, y + 112, w - 56, plan.threshold + ' \u00b0C',
        () => act.threshold(side, -1), () => act.threshold(side, 1));
    UI.text(cv, 'Level', x + 28, y + 204, 18, UI.C.dim);
    UI.choice(cv, 'level_' + side, x + 28, y + 218, w - 56, [[1, '1'], [2, '2'], [3, '3']], plan.level, (l) => act.level(side, l));
    if (side === 'passenger') {
        if (act.follows()) UI.text(cv, 'Same as the driver', x + w - 28, y + 204, 18, UI.C.accent, { align: 'right' });
        else UI.button(cv, 'follow', x + w - 268, y + 178, 240, 34, 'Same as the driver', act.follow);
    }
    UI.text(cv, UI.fit(cv, line || '-', 17, w - 56, UI.M), x + 28, y + h - 16, 17, on ? UI.C.text : UI.C.faint);
}

function start(ctx) {
    const { app, ui, settings, log, background } = ctx;
    const english = (value) => (MESSAGES[value] ? MESSAGES[value][0] : value);
    const act = actions(settings);
    let page = 'seats', testLevel = 1;           // the Test page's level is not saved: it starts low
    const snapshot = () => (background ? background.snapshot() : { outdoor: null, result: 'Service unavailable' });

    function draw(cv) {
        const area = UI.area(cv), state = snapshot(), full = H + (cv.extra || 0);
        cv.fillRect(0, 0, W, full, UI.C.bg);
        const x0 = UI.rail(cv, area, [['seats', 'Seats', seatIcon], ['test', 'Test', testIcon], ['status', 'Status', listIcon]], page, (p) => { page = p; });
        UI.toggle(cv, 'tg_auto', x0, area.y, 'Heat at a cold start', settings.get('auto') === true, act.auto);
        const top = area.y + 70, bottom = area.bottom - 58, w = (area.right - x0 - 20) / 2;
        if (page === 'seats') {
            SEATS.forEach((s, i) => drawSeat(cv, x0 + i * (w + 20), top, w, Math.min(360, bottom - top), s[0], s[1], settings, act,
                state[s[0]] ? english(state[s[0]]) : ''));
        } else if (page === 'test') {
            drawTest(cv, x0, top, area.right - x0, bottom, state, testLevel, (l) => { testLevel = l; },
                (side) => { if (background) background.test(side, testLevel); }, english);
        } else {
            UI.card(cv, x0, top, area.right - x0, bottom - top);
            [['Outside', state.outdoor === null ? 'not read yet' : state.outdoor + ' \u00b0C'], ['This start', english(state.result)],
                ['Driver', state.driver ? english(state.driver) : '-'], ['Passenger', state.passenger ? english(state.passenger) : '-'],
                ['Not possible', 'Rear seats and ventilation']].forEach((row, i) => {
                UI.text(cv, row[0], x0 + 32, top + 58 + i * 58, 20, UI.C.dim, { bold: true });
                UI.text(cv, UI.fit(cv, row[1], 24, area.right - x0 - 300, UI.M), x0 + 260, top + 58 + i * 58, 24);
            });
        }
        UI.chips(cv, x0, area.bottom - 46, area.right, [
            ['Outside', state.outdoor === null ? DOT.wait : DOT.on, state.outdoor === null ? '-' : state.outdoor + ' \u00b0C'],
            ['Automatic', settings.get('auto') === true ? DOT.on : DOT.off, settings.get('auto') === true ? 'On' : 'Off'],
            ['Status', DOT.wait, english(state.result)],
        ]);
    }

    // the bar buttons: the same actions where the kit cannot run the screen by touch (hidden where it does)
    BAR.forEach((id) => { try { ctx.hideButton(id); } catch (e) { /* older kit */ } });
    ui.onClick('BTN_AUTO', act.auto);
    ui.onClick('BTN_DRIVER', () => act.seat('driver'));
    ui.onClick('BTN_PASSENGER', () => act.seat('passenger'));
    ui.onClick('BTN_COLDER', () => act.threshold('driver', -1));
    ui.onClick('BTN_WARMER', () => act.threshold('driver', 1));
    ui.onClick('BTN_LEVEL', () => act.level('driver', seatPlan(settings, 'driver').level % 3 + 1));

    ctx.loop('MAIN', 4, async () => {
        try {
            const cv = ctx.canvas(W, H);
            if (cv.chrome) G.frame(cv, ctx.theme(), ['Bier Heat'], 0, []);
            draw(cv);
            await ui.image('MAIN_GFX', cv);
        } catch (e) { log.error('draw: ' + (e && e.stack || e)); }
    });
}

mgu.run({ background, start });
