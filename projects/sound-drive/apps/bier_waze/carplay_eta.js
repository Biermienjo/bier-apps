'use strict';
/**
 * carplay_eta.js - Bier Waze's arrival time from what CarPlay itself sends the car, so it needs no Waze on the centre
 * screen. Waze puts its arrival, time left and distance left into BMW's ProjectedModeGuiding.waypoints through CarPlay
 * (the same data BMW's own ETA strip uses; finding by arefahmad/idrive7-apps' ETA Bar). Waze sends no turns there
 * (JustAnotherPU/waze-hud: Waze never fills CarPlay's maneuver data), so the turn and the limit still come from the
 * screen reader when Waze is on the centre screen.
 *
 * The structure (as metil31's HUD România test feeds it): a list of waypoints, the last one the destination:
 *   { estimatedArrivalTime: { time: { hour, minute } }, travelTime: seconds (4294967295 = none),
 *     formattedDistance: { rawDistance: metres, distance: '12.0', unit: 'KM' | 'MILE_US' ... }, isCheckeredFlag }
 * Values may come wrapped in { value: ... } at any level. Our own code.
 */

const NONE = 4294967295;

/** Unwraps { value: x } as often as it is wrapped. */
function un(v) {
    let x = v;
    for (let i = 0; i < 4 && x && typeof x === 'object' && !Array.isArray(x) && 'value' in x && Object.keys(x).length === 1; i++) x = x.value;
    return x;
}

/** The waypoint list out of the field's value, or []. */
function listOf(raw) {
    let v = un(raw);
    if (v && !Array.isArray(v) && typeof v === 'object' && 'waypoints' in v) v = un(v.waypoints);
    return Array.isArray(v) ? v.map(un).filter((w) => w && typeof w === 'object') : [];
}

const two = (n) => (n < 10 ? '0' : '') + n;

/** km as Waze writes it in Belgium: one decimal under 10 km (with a comma), whole km above. */
function km(metres) {
    const k = metres / 1000;
    return k < 10 ? k.toFixed(1).replace('.', ',') + ' km' : Math.round(k) + ' km';
}

function duration(sec) {
    const min = Math.max(1, Math.round(sec / 60));
    return min < 60 ? min + ' min' : Math.floor(min / 60) + ':' + two(min % 60) + ' u';
}

/**
 * The destination out of ProjectedModeGuiding.waypoints: { arrival: 'HH:MM', duration: '24 min', distance: '19 km' },
 * or null when CarPlay sent nothing usable (no route, zeros, invalid values).
 */
function decodeWaypoints(raw) {
    const list = listOf(raw);
    if (!list.length) return null;
    const dest = list[list.length - 1];
    const t = un(dest.estimatedArrivalTime), time = t && un(t.time);
    const h = time && Number(un(time.hour)), m = time && Number(un(time.minute));
    const arrival = Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h < 24 && m >= 0 && m < 60 ? two(h) + ':' + two(m) : '';
    const tt = Number(un(dest.travelTime));
    const secs = Number.isFinite(tt) && tt > 0 && tt !== NONE ? tt : 0;
    const fd = un(dest.formattedDistance) || {};
    const raw2 = Number(un(fd.rawDistance));
    let distance = '';
    if (Number.isFinite(raw2) && raw2 > 0 && raw2 !== NONE) distance = km(raw2);
    else if (fd.distance && /KM/i.test(String(un(fd.unit) || ''))) distance = String(un(fd.distance)).replace('.', ',') + ' km';
    if (!arrival && !secs && !distance) return null;
    return { arrival: arrival || '--:--', duration: secs ? duration(secs) : '', distance };
}

module.exports = { decodeWaypoints, listOf, un, km };
