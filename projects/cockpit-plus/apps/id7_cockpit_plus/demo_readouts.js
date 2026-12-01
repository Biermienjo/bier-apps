'use strict';
/**
 * demo_readouts.js - example values for the readouts that only show now and then (the car ahead, the turn, the road
 * name, the arrival time), so they can be seen and moved (0.13.0, Biermienjo/bier-apps). Unlike the "Demo data"
 * setting, the car's real values stay, its speed above all. Only standing still: driving ends it, so no made-up
 * distance is ever on the road. It ends by itself after two minutes. Pure. Node 8.
 */
const lane = (follow, others, hi) => ({ follow, follows: follow === 'NONE' ? [] : [follow], others, hi, info: 'NONE' });
const LANES = { lanes: [lane('NONE', ['LEFT'], false), lane('NONE', ['STRAIGHT_ON'], false), lane('RIGHT', [], true)],
    rec: 2, markers: ['SOLID', 'DASHED', 'DASHED', 'SOLID'] };
// the example turn: 120 m ahead, near enough for the cluster's turn card
const NAV = {
    routeActive: true, guide: 'BMW', hasLanes: true, lanes: LANES, turnDistMeters: 120,
    show: { kind: 'turn', dir: 'RIGHT', geom: null, exit: null, exitAngle: null, side: null, dist: '120', unit: 'm',
        uk: false, exitBadge: null, road: 'Voorbeeldstraat', lanes: LANES, then: null },
    eta: { hour: 20, min: 45, text: '20:45', remainSec: 1320, remainMeters: 12400 },
    summary: 'Example turn',
};

const MAX_MS = 120000, STILL_KMH = 1.5;
const standing = (t) => !(t && typeof t.speedKmh === 'number' && t.speedKmh > STILL_KMH);

class DemoReadouts {
    constructor() { this.untilMs = 0; }
    on(nowMs) { return this.untilMs > nowMs; }
    /** One press. Returns whether the examples are on now. */
    toggle(telemetry, nowMs) {
        this.untilMs = !this.on(nowMs) && standing(telemetry) ? nowMs + MAX_MS : 0;
        return this.on(nowMs);
    }
    /** The car's data with the examples laid in; the same object when they are off. */
    apply(telemetry, nowMs) {
        if (!this.on(nowMs)) return telemetry;
        if (!standing(telemetry)) { this.untilMs = 0; return telemetry; }
        const live = telemetry.hudNav || {};
        const nav = Object.assign({}, NAV, {
            wocHudShowing: live.wocHudShowing, miniMapActive: live.miniMapActive,
            miniMapReason: live.miniMapReason, hudSlots: live.hudSlots,
        });
        const or = (v, example) => (typeof v === 'number' && isFinite(v) ? v : example);
        return Object.assign({}, telemetry, {
            leadVehicle: { active: true, gapM: 38, headwaySec: 1.8, relSpeedKmh: -4, status: 'demo' },
            hudNav: nav, navRouteActive: true, navHasLanes: true,
            cabinTempC: or(telemetry.cabinTempC, 21.5), soc: or(telemetry.soc, 68),
        });
    }
    /** A "step aside for a route" HUD mode would hide the HUD for the example route. */
    settings(values) {
        if (!this.untilMs || !/^yield_/.test(String(values && values.hudNavMode))) return values;
        return Object.assign({}, values, { hudNavMode: 'own_nav_minimap' });
    }
}

module.exports = { DemoReadouts, MAX_MS };
