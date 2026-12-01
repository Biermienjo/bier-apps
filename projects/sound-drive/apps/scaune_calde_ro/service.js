'use strict';

const START_MS = 75000;
const TEMP_MS = 120000;
const SPEED_MS = 5000;
const SIDES = ['driver', 'passenger'];
const CANCELLED = 'Anulat pentru această pornire';
const LABELS = {
    unsupported: 'Traseu BDC neconfirmat',
    already: 'Încălzire deja activă',
    restricted: 'Încălzire limitată de mașină',
    cancelled: 'Activare anulată',
    unconfirmed: 'Comandă neconfirmată',
    accepted: 'Comandă acceptată, stare neconfirmată',
    reported: 'Încălzire raportată activă',
};

const MESSAGES = {
    'Bezig met een andere controle': ['Another check is running', 'Alta verificare in curs'],
    'Auto niet in READY': ['The car is not in READY', 'Masina nu este in READY'],
    'Test: wacht op stilstand': ['Test: waiting for standstill and speed', 'Test: asteapta oprirea'],
    'Anulat pentru această pornire': ['Canceled for this start', 'Anulat pentru aceasta pornire'],
    'Traseu BDC neconfirmat': ['BDC route unconfirmed', 'Traseu BDC neconfirmat'],
    'Încălzire deja activă': ['Heating already on', 'Incalzire deja activa'],
    'Încălzire limitată de mașină': ['Heating restricted by vehicle', 'Incalzire limitata de masina'],
    'Activare anulată': ['Activation canceled', 'Activare anulata'],
    'Comandă neconfirmată': ['Command unconfirmed', 'Comanda neconfirmata'],
    'Comandă acceptată, stare neconfirmată': ['Command accepted, state unconfirmed', 'Comanda acceptata, stare neconfirmata'],
    'Încălzire raportată activă': ['Vehicle reported heating on', 'Incalzire raportata activa'],
    'Așteaptă o pornire a mașinii': ['Waiting for a vehicle start', 'Asteapta o pornire a masinii'],
    'Starea pornirii nu a putut fi salvată': ['Could not save startup state', 'Starea pornirii nu a putut fi salvata'],
    'Pornire automată dezactivată': ['Automatic startup disabled', 'Pornire automata dezactivata'],
    'Verifică setările de încălzire': ['Check heating settings', 'Verifica setarile de incalzire'],
    'Așteaptă temperatura și viteza': ['Waiting for temperature and speed', 'Asteapta temperatura si viteza'],
    'Fereastra de pornire a expirat': ['Startup window expired', 'Fereastra de pornire a expirat'],
    'Temperatura nu este sub prag': ['Temperature is at or above the threshold', 'Temperatura nu este sub prag'],
    'Verifică modulul scaunelor': ['Checking seat controller', 'Verifica modulul scaunelor'],
    'Modul BDC compatibil nedetectat': ['Compatible BDC controller not detected', 'Modul BDC compatibil nedetectat'],
    'Verifică modulul scaunului': ['Checking seat controller', 'Verifica modulul scaunului'],
    'Verificare încheiată pentru această pornire': ['Checks complete for this start', 'Verificare incheiata pentru aceasta pornire'],
    'Comunicarea cu modulul a eșuat': ['Controller communication failed', 'Comunicarea cu modulul a esuat'],
};

function exteriorTemperature(raw) {
    return Number.isInteger(raw) && raw >= 0 && raw <= 200 ? raw / 2 - 40 : null;
}

/**
 * A seat's own threshold and level (0.2.0). The passenger's follow the driver's until set: a threshold of null and a
 * level of 0 mean "as the driver", so a car that had one shared choice keeps it.
 */
function seatPlan(settings, side) {
    const own = side === 'passenger';
    const level = own ? settings.get('passengerLevel') : 0;
    const threshold = own ? settings.get('passengerThreshold') : null;
    return {
        level: level ? level : settings.get('level'),
        threshold: threshold === null || threshold === undefined ? settings.get('threshold') : threshold,
    };
}
function validPlan(p) {
    return Number.isInteger(p.level) && p.level >= 1 && p.level <= 3 &&
        Number.isInteger(p.threshold) && p.threshold >= -5 && p.threshold <= 15;
}

function createService(settings, marker, makeBdc, now, checkGapMs) {
    let armed = marker.load(), condition, start = null, busy = false, stopped = false;
    let outdoor = null, tempAt = 0, speed, speedAt = 0;
    let result = 'Așteaptă o pornire a mașinii';
    let seatStatus = {};
    const answers = {};

    function storeArm(value) {
        try { marker.save(value); armed = value; return true; }
        catch (err) {
            armed = false;
            result = 'Starea pornirii nu a putut fi salvată';
            return false;
        }
    }

    function cancel() {
        if (!start) return;
        start = null;
        result = CANCELLED;
    }

    function observeCondition(next) {
        if (stopped || next === condition) return;
        const wasReady = condition === 10;
        condition = next;
        if (next !== 10) {
            if (wasReady) cancel();
            if (next === 1 || next === 2 || next === 3 || next === 5) storeArm(true);
            return;
        }
        if (!armed) return;
        // Consume the observed OFF → READY cycle before any request. A restart
        // of the app in the same drive cannot send a second activation.
        if (!storeArm(false)) return;
        seatStatus = {};
        if (settings.get('auto') !== true) { result = 'Pornire automată dezactivată'; return; }
        const sides = SIDES.filter((side) => settings.get(side) === true);
        const plans = {};
        sides.forEach((side) => { plans[side] = seatPlan(settings, side); });
        if (!sides.length || !sides.every((side) => validPlan(plans[side]))) {
            result = 'Verifică setările de încălzire';
            return;
        }
        start = { deadline: now() + START_MS, sides, plans, weighed: false, bdc: null, due: 0 };
        result = 'Așteaptă temperatura și viteza';
    }

    /**
     * 0.4.0: the Test page. One seat now, at a chosen level: no cold start and no temperature. Everything about the
     * car stays: ready, standing still, the same controller and seat checks, one command, no resend.
     */
    function test(side, level) {
        if (stopped || SIDES.indexOf(side) < 0 || !Number.isInteger(level) || level < 1 || level > 3) return false;
        if (start || busy) { result = 'Bezig met een andere controle'; return false; }
        if (condition !== 10) { result = 'Auto niet in READY'; return false; }
        delete seatStatus[side];
        const plans = {};
        plans[side] = { level: level, threshold: Infinity };
        start = { manual: true, deadline: now() + START_MS, sides: [side], plans, weighed: true, bdc: null, due: 0 };
        result = 'Test: wacht op stilstand';
        return true;
    }

    function observeSpeed(raw) {
        speed = Number.isInteger(raw) && raw >= 0 && raw < 65535 ? raw : undefined;
        speedAt = now();
        if (speed > 0) cancel();
    }

    async function tick() {
        const current = start, time = now();
        if (!current || busy || stopped) return;
        if (time > current.deadline) {
            start = null;
            result = 'Fereastra de pornire a expirat';
            return;
        }
        if (time < current.due || speed !== 0 || time - speedAt > SPEED_MS ||
            !current.manual && (outdoor === null || time - tempAt > TEMP_MS)) return;
        // each seat's threshold weighed once, on the first reading: one too warm then is not heated later
        if (!current.weighed) {
            current.weighed = true;
            current.sides = current.sides.filter((side) => {
                if (outdoor < current.plans[side].threshold) return true;
                seatStatus[side] = 'Temperatura nu este sub prag';
                return false;
            });
            if (!current.sides.length) {
                start = null;
                result = 'Temperatura nu este sub prag';
                return;
            }
        }
        const colder = (threshold) => !stopped && start === current && condition === 10 &&
            now() <= current.deadline && speed === 0 && now() - speedAt <= SPEED_MS &&
            (current.manual || outdoor !== null && now() - tempAt <= TEMP_MS && outdoor < threshold);
        const allowed = () => colder(Math.max.apply(null, current.sides.map((side) => current.plans[side].threshold)));
        busy = true;
        try {
            if (!current.bdc) {
                result = 'Verifică modulul scaunelor';
                const bdc = await makeBdc();
                if (!allowed()) { if (start === current) cancel(); return; }
                const known = await bdc.identity();
                if (!allowed()) { if (start === current) cancel(); return; }
                if (!known) {
                    start = null;
                    result = 'Modul BDC compatibil nedetectat';
                    return;
                }
                current.bdc = bdc;
            }
            const pending = [];
            for (const side of current.sides) {
                const mine = () => colder(current.plans[side].threshold);
                if (!mine()) { if (start === current) cancel(); return; }
                const state = await current.bdc.check(side, mine);
                if (state === 'checking') {
                    pending.push(side);
                    seatStatus[side] = 'Verifică modulul scaunului';
                    continue;
                }
                const outcome = state === 'ready' ? await current.bdc.heat(side, current.plans[side].level, mine) : state;
                seatStatus[side] = LABELS[outcome];
            }
            if (start !== current) return;
            if (pending.length) {
                current.sides = pending;
                current.due = now() + checkGapMs;
            } else {
                start = null;
                result = 'Verificare încheiată pentru această pornire';
            }
        } catch (err) {
            if (start === current) {
                start = null;
                result = 'Comunicarea cu modulul a eșuat';
            }
        } finally { busy = false; }
    }
    return {
        observeCondition, observeSpeed, tick, cancel, test,
        heard(what, answer) { answers[what] = answer; },
        needsSpeed() { return !!start && (speed === undefined || now() - speedAt >= 2000); },
        observeTemperature(raw) { outdoor = exteriorTemperature(raw); tempAt = now(); },
        stop() { stopped = true; cancel(); },
        snapshot() {
            return { outdoor, result, driver: seatStatus.driver, passenger: seatStatus.passenger, answers: Object.assign({}, answers),
                running: !!start, waitSec: start && start.due ? Math.max(0, Math.ceil((start.due - now()) / 1000)) : 0 };
        },
    };
}

module.exports = { createService, seatPlan, exteriorTemperature, MESSAGES };
