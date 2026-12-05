'use strict';
/**
 * comfort.js - Bier Comfort's background (0.5.0, was Bier Heat): the front seats moved (hold to move, three memories a
 * seat), heated through their own seat modules (now, or by itself at a cold start), and easy exit for the driver.
 *
 * The parts: seat_link.js (the only way to the seat modules, with its write gate), seat_mover.js, seat_heat.js and
 * easy_exit.js. This file keeps the car's state (power state, speed, outside temperature, the driver's door, the
 * brake), the cold-start rule Bier Heat had (settings kept: auto, threshold, driver, passenger, level and the
 * passenger's own threshold and level), and the memories (a file next to the settings).
 */

const { SIDES, createLink } = require('./seat_link');
const { SeatMover, MOTORS } = require('./seat_mover');
const { SeatHeat } = require('./seat_heat');
const { EasyExit } = require('./easy_exit');
const { DscBrake } = require('./brake_dsc');

const DRIVING = [8, 10, 12];           // drive readiness being set up, READY, being ended: the car may move
const SPEED_FRESH_MS = 2500;
// 0.5.1: the outside temperature is only sent when it changes, so a reading up to an hour old still counts, and it is
// asked for (main.js) while the cold-start rule waits; the rule waits 3 minutes (was 75 s, often too short)
const TEMP_FRESH_MS = 3600000;
const START_MS = 180000;
const RULE_KEYS = ['auto', 'threshold', 'passengerThreshold', 'level', 'passengerLevel', 'driver', 'passenger'];
const MEMORIES = 3;

function exteriorTemperature(raw) {
    return Number.isInteger(raw) && raw >= 0 && raw <= 200 ? raw / 2 - 40 : null;
}

/** A seat's own threshold and level; the passenger's follow the driver's until set (null / 0 = as the driver). */
function seatPlan(settings, side) {
    const own = side === 'passenger';
    const level = own ? settings.get('passengerLevel') : 0;
    const threshold = own ? settings.get('passengerThreshold') : null;
    return {
        level: level ? level : settings.get('level'),
        threshold: threshold === null || threshold === undefined ? settings.get('threshold') : threshold,
    };
}
const validPlan = (p) => Number.isInteger(p.level) && p.level >= 1 && p.level <= 3 &&
    Number.isInteger(p.threshold) && p.threshold >= -5 && p.threshold <= 15;

/**
 * o: { settings, makeDiag (async () => Diag), replyTo, marker { load, save } (the cold start's OFF seen),
 *      memory { load () => object, save (object) }, now, sleep, log }
 */
function createComfort(o) {
    const { settings, log } = o;
    const now = o.now || Date.now;
    let condition, speed, speedAt = 0, outdoor = null, tempAt = 0, stopped = false, gear = null;
    let readyLeftAt = 0, doorOpen = null, lastBrake, doorOpenedAt = 0;          // 0.5.3: easy exit
    let linkTryAt = 0, prepareAt = 0, dsc = null, watchUntil = 0;
    let armed = o.marker.load();
    let cold = null, coldResult = 'waiting for a cold start';
    const answers = {};
    let link = null, linking = null, linkError = '';
    const movers = {}, probeAt = {}, holds = {};
    let heat = null, exit = null;
    let memory = {};
    try { memory = o.memory.load() || {}; } catch (e) { memory = {}; }

    // 0.5.3: the speed is only sent when it changes, so with the driver's door open a last speed of 0 still counts
    // (Nathan gets out with the car still in READY: it switches itself off only after the door opened)
    const standstill = () => (condition !== undefined && DRIVING.indexOf(condition) < 0) ||
        (speed === 0 && (now() - speedAt <= SPEED_FRESH_MS || doorOpen === true)) || gear === 'P';
    /**
     * A door opening now means getting out: the car is in READY, or left it less than a minute ago and the door has not
     * been opened since (0.5.7: getting back in within the minute is not getting out).
     */
    const afterDrive = () => condition === 10 ||
        (readyLeftAt > 0 && now() - readyLeftAt < 60000 && doorOpenedAt <= readyLeftAt);
    const ready = () => condition === 10;

    /** The link and the parts on it, once (the diagnostic proxy comes up asynchronously). */
    function ensure() {
        if (link) return Promise.resolve(true);
        if (!linking) {
            linking = o.makeDiag().then((diag) => {
                if (!diag || !diag.p) throw new Error('the diagnostic link did not come up');
                link = createLink(diag, o.replyTo, (what, answer) => { answers[what] = answer; });
                SIDES.forEach((side) => {
                    movers[side] = new SeatMover(link, side, { now, sleep: o.sleep, speedOk: standstill, log });
                });
                heat = new SeatHeat(link, { now, log });
                exit = new EasyExit(movers.driver, { enabled: () => settings.get('easyExit') === true,
                    cm: () => Number(settings.get('easyExitCm')) || 5, now, log, afterDrive, prepare: prepareDriver,
                    store: {
                        load: () => memory.exit || null,
                        save: (v) => { if (v) memory.exit = v; else delete memory.exit; saveMemory(); },
                    } });
                dsc = new DscBrake(link, { now });
                // 0.6.4: the car started before the link was up (the head unit boots as the driver gets in): a saved
                // "out" comes forward for that start too
                if (condition === 8 || condition === 10) exit.condition(condition, undefined);
                return true;
            }).catch((e) => { linkError = String(e && e.message || e); linking = null; return false; });
        }
        return linking;
    }

    /** Asks both seat modules what they are (read only). At most every 20 s unless forced. */
    async function probe(force) {
        if (!await ensure()) return false;
        for (const side of SIDES) {
            if (movers[side].busy()) continue;
            if (!force && probeAt[side] && now() - probeAt[side] < 20000 && movers[side].info.ok) continue;
            probeAt[side] = now();
            await movers[side].probe();
        }
        return true;
    }

    /** 0.5.3: checks the driver's seat module for easy exit when it is not usable yet (at most every 5 s). */
    async function prepareDriver() {
        if (!await ensure()) return;
        const mv = movers.driver;
        if (mv.busy() || mv.info.ok || (prepareAt && now() - prepareAt < 5000)) return;
        prepareAt = probeAt.driver = now();
        await mv.probe();
    }

    function brakeText() {
        return (dsc ? dsc.text() : 'DSC not asked yet') + '  (signal: ' + (lastBrake === undefined ? 'not seen' : String(lastBrake)) + ')';
    }

    // ---- the cold start (Bier Heat's rule) ----
    function storeArm(value) {
        try { o.marker.save(value); armed = value; return true; } catch (e) { armed = false; coldResult = 'could not save the start state'; return false; }
    }
    function observeCondition(next) {
        if (stopped || next === condition) return;
        const wasReady = condition === 10, prev = condition;
        if (wasReady) readyLeftAt = now();
        condition = next;
        if (exit) exit.condition(next, prev);
        if (next !== 10) {
            if (wasReady) cold = null;
            if (next === 1 || next === 2 || next === 3 || next === 5) storeArm(true);
            return;
        }
        if (!armed || !storeArm(false)) return;       // one OFF -> READY, one try (a restart of the app cannot heat twice)
        planCold();
    }
    /** The cold-start rule for this drive: at READY after the car was off, or (0.5.1) when its settings change in READY. */
    function planCold() {
        if (settings.get('auto') !== true) { coldResult = 'heating at a cold start is off'; cold = null; return; }
        const sides = SIDES.filter((side) => settings.get(side) === true && !(heat && heat.level(side) > 0));
        const plans = {};
        sides.forEach((side) => { plans[side] = seatPlan(settings, side); });
        if (!sides.length) { coldResult = 'no seat to heat (switched off, or already heating)'; cold = null; return; }
        if (!sides.every((side) => validPlan(plans[side]))) { coldResult = 'check the heating settings'; cold = null; return; }
        cold = { deadline: now() + START_MS, sides, plans };
        coldResult = 'waiting for the outside temperature';
    }
    async function coldTick() {
        if (!cold) return;
        if (now() > cold.deadline) { cold = null; coldResult = 'no outside temperature in time'; return; }
        if (outdoor === null || now() - tempAt > TEMP_FRESH_MS) return;
        const c = cold;
        cold = null;
        const minutes = Number(settings.get('autoMinutes')) || 15;
        const heated = c.sides.filter((side) => outdoor < c.plans[side].threshold);
        if (!heated.length) { coldResult = outdoor + ' °C: not colder than ' + c.sides.map((side) => c.plans[side].threshold + ' °C').join(' / '); return; }
        if (!await ensure()) { coldResult = 'no diagnostic link: ' + linkError; return; }
        heated.forEach((side) => heat.set(side, c.plans[side].level, minutes, 'auto'));
        coldResult = outdoor + ' °C: heating ' + heated.join(' and ') + ' for ' + minutes + ' min';
    }

    // ---- memories ----
    function saveMemory() { try { o.memory.save(memory); return true; } catch (e) { log.warn('memories: ' + e); return false; } }

    let lastTick = 0;
    return {
        observeCondition,
        /**
         * statusCarSpeed2's speedVehicleCentreOfGravity (1/64 km/h). 0.5.6: also as { value } or a string (as Bier Route
         * reads it), and under 1 km/h counts as 0: 0.5.5 took only the exact number 0, so in READY the car was never
         * known to stand still and easy exit did nothing until START-STOP had switched it off.
         */
        observeSpeed(raw) {
            const v = raw && typeof raw === 'object' ? raw.value : raw;
            const n = v === '' || v === null || v === undefined ? NaN : Number(v);
            // 0.5.8: an invalid reading (the car switching itself off) keeps the last one: it made the car "moving or
            // unknown" right when the door opened, so the seat waited, or stopped half-way and never came back
            if (!(isFinite(n) && n >= 0 && n < 65535)) return;
            speed = n / 64 < 1 ? 0 : n / 64;
            speedAt = now();
        },
        /** 0.5.6: the selector (VehicleInformation.statusGearboxDrive.statusActualStageDrive): in P the car stands still. */
        observeGear(raw) {
            const v = raw && typeof raw === 'object' ? raw.value : raw;
            const g = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' }[typeof v === 'string' ? v.trim().toUpperCase() : v];
            if (g) gear = g;                // 0.5.8: an invalid value (switching off) keeps the last gear
        },
        observeTemperature(raw) { const v = exteriorTemperature(raw); if (v !== null) { outdoor = v; tempAt = now(); } },
        /** Whether the outside temperature should be asked for now (the cold-start rule waits for it). */
        needsTemperature() { return !!cold && (outdoor === null || now() - tempAt > 30000); },
        /** A setting changed: the cold-start rule is weighed again while the car is in READY (0.5.1). */
        settingsChanged(key) { if (RULE_KEYS.indexOf(key) >= 0 && ready() && !stopped) planCold(); },
        observeDoor(open) {
            const opening = open === true && doorOpen !== true;
            const eligible = opening ? afterDrive() : undefined;
            if (opening) doorOpenedAt = now();
            if (open === true || open === false) doorOpen = open;
            if (exit) exit.door(open, eligible); else if (open !== null) ensure().then(() => exit && exit.door(open, eligible));
        },
        /** statusBrakingDriver: shown, and used only while the DSC gives nothing (0.5.4). */
        observeBrake(raw) { lastBrake = raw; if (exit && !(dsc && dsc.pressed() !== null)) exit.brake(raw); },
        /** The Exit page is open: the DSC's brake is read for it (shown live). */
        watchBrake() { watchUntil = now() + 3000; if (!link && settings.get('easyExit') === true) ensure(); },
        /** Whether the speed should be asked for now (it is only sent when it changes). */
        needsSpeed() { return DRIVING.indexOf(condition) >= 0 && now() - speedAt >= 1000; },
        standstill, probe, ensure,

        /**
         * Hold to move one motor; resolves with why it stopped. 0.5.9: the seat module is checked only when it is not
         * known yet (and only that seat): before, both seats were checked again after 20 s, which on the car's slow
         * answers held the move up 5-10 s; and a finger lifted in that time was missed, so the seat then ran 10 s.
         */
        async hold(side, m, dir) {
            const token = holds[side] = { released: false };
            if (!await ensure()) return 'no diagnostic link';
            const mv = movers[side];
            if (!mv.info.ok && !mv.busy()) { probeAt[side] = now(); await mv.probe(); }
            if (token.released) return 'released';
            if (!mv.info.ok) return mv.info.reason;
            if (!mv.usable(m)) return 'that motor cannot be moved';
            if (exit && exit.state !== 'idle' && side === 'driver') return 'easy exit is busy';
            return mv.hold(m, dir);
        },
        release(side) { if (holds[side]) holds[side].released = true; if (movers[side]) movers[side].release(); },
        stopAll(why) { SIDES.forEach((side) => movers[side] && movers[side].stop(why || 'stopped')); },

        async saveSlot(side, slot) {
            if (!Number.isInteger(slot) || slot < 0 || slot >= MEMORIES || !await probe(false)) return false;
            const mv = movers[side];
            if (!mv.info.ok || mv.busy()) return false;
            const pos = await mv.positions();
            if (!pos) return false;
            const saved = {};
            MOTORS.forEach((d) => { if (mv.usable(d.m) && pos[d.m] !== null) saved[d.m] = pos[d.m]; });
            memory[side] = (memory[side] || []).slice(0, MEMORIES);
            while (memory[side].length < MEMORIES) memory[side].push(null);
            memory[side][slot] = { at: now(), pos: saved };
            return saveMemory();
        },
        async recallSlot(side, slot) {
            const m = memory[side] && memory[side][slot];
            if (!m || !m.pos) return 'nothing saved there';
            if (!await probe(false)) return 'no diagnostic link';
            const mv = movers[side];
            if (!mv.info.ok) return mv.info.reason;
            if (side === 'driver' && exit && exit.state !== 'idle') return 'easy exit is busy';
            return mv.goTo(m.pos);
        },
        slots(side) { const m = memory[side] || []; return Array.from({ length: MEMORIES }, (_, i) => !!(m[i] && m[i].pos)); },

        /** Heat a seat now at level 0-3 (0 = off), until the car is switched off. */
        async heatNow(side, level) {
            if (!ready()) return 'only in READY';
            if (!await ensure()) return 'no diagnostic link';
            return heat.set(side, level, 0, 'manual') ? '' : 'not possible';
        },

        /** Every 250 ms. */
        async tick() {
            if (stopped) return;
            const t = now();
            if (t - lastTick < 200) return;
            lastTick = t;
            await coldTick();
            // 0.5.3: with easy exit on, the link is up and the driver's seat checked ahead (in READY), so a door
            // opening acts at once; a seat saved as "out" before a restart comes back on the brake
            if (settings.get('easyExit') === true) {
                // 0.6.4: with the seat saved as back, tried every 3 s (the diagnostic link is late at a boot)
                if (!link && t - linkTryAt >= (memory.exit && memory.exit.home !== undefined ? 3000 : 30000)) { linkTryAt = t; ensure(); }
                if (link && condition === 10 && !movers.driver.info.ok && t - (prepareAt || -1e9) >= 30000) await prepareDriver();
            }
            // 0.5.4: the brake from the DSC while easy exit waits for it, or while the Exit page shows it; not while a seat
            // move runs (its reads share the line with the move's)
            if (dsc && exit && (exit.wantsBrake() || t < watchUntil) && !movers.driver.busy()) {
                const wasSilent = dsc.misses >= 3;
                const p = await dsc.poll();
                if (p !== null) exit.brake(p ? 1 : 0);
                if (wasSilent !== dsc.misses >= 3) log.info('easy exit: DSC ' + (wasSilent ? 'answers again: ' + dsc.text() : 'gives no answer'));
            }
            if (exit) await exit.tick();
            if (heat) await heat.tick(ready());
        },

        stop() {
            stopped = true;
            cold = null;
            SIDES.forEach((side) => movers[side] && movers[side].stop('app stopped'));
        },

        snapshot() {
            const seat = (side) => {
                const mv = movers[side];
                return {
                    checked: !!(mv && probeAt[side]), ok: !!(mv && mv.info.ok), reason: mv ? mv.info.reason : linkError || 'not checked yet',
                    motors: mv ? mv.info.motors.map((x) => ({ m: x.m, fitted: x.fitted, usable: x.usable, why: x.why })) : [],
                    busy: !!(mv && mv.busy()), lastStop: mv ? mv.lastStop : '', slots: this.slots(side),
                    heat: heat ? heat.level(side) : 0, heatStatus: heat ? heat.status[side] : '',
                };
            };
            return {
                outdoor, ready: ready(), standstill: standstill(), condition, gear, speed, coldResult, linkError,
                driver: seat('driver'), passenger: seat('passenger'),
                exit: exit ? { state: exit.state, status: exit.status, door: exit.doorOpen, brake: brakeText() } : { state: 'idle', status: '', door: doorOpen, brake: brakeText() },
                answers: Object.assign({}, answers),
            };
        },
    };
}

module.exports = { createComfort, seatPlan, exteriorTemperature, validPlan, MEMORIES, DRIVING };
