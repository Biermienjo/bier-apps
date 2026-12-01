'use strict';
/**
 * element_offsets.js - every readout of Bier Cockpit moved on its own (0.10.0, Biermienjo/bier-apps).
 *
 * A saved move per layer (setting "elementOffsets": { <layer>: { dx, dy } }), added where the layer is made
 * (OverlayRenderer._ensureOrLocal), on top of Cockpit's own layout and nudges, 10 px a press, held on its screen.
 * Not here: the speed (its own X/Y on "Widget Position Studio"; its GPU digits do not pass through that place) and
 * the right-wing widget (its shape is calibrated to the cluster's mask). Pure. Node 8.
 */
const SCREENS = { hud: { w: 800, h: 480 }, panel: { w: 1920, h: 720 } };
const MOVE = 10, LIMIT = 1900;
const ELEMENTS = [
    ['hud_main', 'HUD: gear, kW and brake bar'],
    ['hud_headway', 'HUD: distance to the car ahead'],
    ['hud_nav', 'HUD: navigation arrows and lanes'],
    ['hud_road', 'HUD: road name'],
    ['below_speed', 'Cluster: readouts under the speed'],
    ['guidance_turn_card', 'Cluster: turn card'],
    ['eta_pill', 'Cluster: arrival time'],
    ['gear_d', 'Cluster: gear number'],
    ['brake_rail', 'Cluster: brake bar'],
    ['corner_left', 'Cluster: lower left temperatures'],
    ['corner_right', 'Cluster: lower right value'],
    ['cabin_temp', 'Cluster: cabin temperature'],
    ['hv_soc_gauge', 'Cluster: battery gauge'],
];
const KNOWN = ELEMENTS.reduce((o, e) => { o[e[0]] = true; return o; }, {});
const num = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(-LIMIT, Math.min(LIMIT, Math.round(v))) : 0);

function offset(offsets, name) {
    const o = KNOWN[name] && offsets && offsets[name];
    return { dx: num(o && o.dx), dy: num(o && o.dy) };
}
/** The layer options with its move applied; the same object when it has none. */
function apply(offsets, name, opts) {
    const o = offset(offsets, name), screen = opts && SCREENS[opts.target];
    if ((!o.dx && !o.dy) || !screen) return opts;
    return Object.assign({}, opts, {
        x: Math.max(0, Math.min(Math.max(0, screen.w - opts.w), opts.x + o.dx)),
        y: Math.max(0, Math.min(Math.max(0, screen.h - opts.h), opts.y + o.dy)),
    });
}
/** One press: the new elementOffsets. what: left, right, up, down, reset. */
function change(offsets, name, what) {
    const all = Object.assign({}, offsets), o = offset(offsets, name);
    if (what === 'left') o.dx -= MOVE;
    else if (what === 'right') o.dx += MOVE;
    else if (what === 'up') o.dy -= MOVE;
    else if (what === 'down') o.dy += MOVE;
    else if (what === 'reset') { o.dx = 0; o.dy = 0; }
    if (o.dx || o.dy) all[name] = { dx: num(o.dx), dy: num(o.dy) }; else delete all[name];
    return all;
}
const signed = (n) => (n > 0 ? '+' + n : String(n));
function status(offsets, index) {
    const e = ELEMENTS[index], o = offset(offsets, e[0]);
    return [(index + 1) + ' of ' + ELEMENTS.length + '  ' + e[1], 'Moved: X ' + signed(o.dx) + ' px, Y ' + signed(o.dy) + ' px'];
}

module.exports = { ELEMENTS, apply, change, offset, status };
