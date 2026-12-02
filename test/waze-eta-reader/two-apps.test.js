'use strict';
// Reader 0.5.6: Bier Route and Bier Cockpit's Bier Cluster ask the reader at the same time. Car, 2 Dec 2026: arrival and
// turn showed about one time in ten. From the repo root: node test/waze-eta-reader/two-apps.test.js
const assert = require('assert');
const { state } = require('../../projects/sound-drive/tools/waze-eta-reader/reader');

let time = 1000;
const eta = { arrival: '08:47', duration: '8 min', distance: '3,4 km', layout: 'fullscreen' };
const turn = { kind: 'left', distance: '120 m' };
const frame = (r, e, t) => { time += 500; r.result(r.captureToken(), e, 'no-eta', t, null, time); };

// 1. Bier Route asks 'eta' (no turn card switched on in it) every 250 ms, Bier Cluster 'start' + 'bier' every 400 ms
{
    const r = state(() => time);
    r.setFront(true);
    for (let i = 0; i < 8; i++) {
        r.start('bier'); r.start('navigation', true);   // Bier Cluster
        r.start('navigation', false);                    // Bier Route, arrival only
        frame(r, eta, Object.assign({}, turn));
    }
    const snap = r.snapshot();
    assert.ok(snap.eta && snap.eta.arrival === '08:47', 'the arrival is there');
    assert.ok(snap.turn && snap.turn.distance === '120 m', 'Bier Route\'s arrival-only lease does not take the turn away');
    console.log('ok   two apps: Bier Route\'s "eta" keeps Bier Cluster\'s turns');
}

// 2. Bier Route stops (its parts hidden, or the car not ready for it): Bier Cluster keeps reading
{
    const r = state(() => time);
    r.setFront(true);
    for (let i = 0; i < 3; i++) { r.start('bier'); r.start('navigation', true); frame(r, eta, Object.assign({}, turn)); }
    r.stop();
    assert.ok(r.snapshot().eta, 'Bier Route\'s stop leaves Bier Cluster\'s arrival');
    frame(r, eta, Object.assign({}, turn));
    assert.ok(r.snapshot().turn, 'and its turn');
    // nobody left: then it does stop
    time += 13000;
    r.stop();
    assert.strictEqual(r.snapshot().active, false, 'with no lease left it stops');
    console.log('ok   two apps: Bier Route\'s "stop" does not wipe what Bier Cluster reads');
}

// 3. no CarPlay screen event since the reader started (CarPlay was already showing): it keeps looking after 45 s
{
    const r = state(() => time);
    r.start('bier');
    time += 60000; r.start('bier');
    assert.notStrictEqual(r.captureToken(), null, 'still looking a minute later');
    r.setFront(false);
    assert.strictEqual(r.captureToken(), null, 'BMW\'s own screen in front: not looking');
    console.log('ok   an unknown screen is looked at; BMW\'s own screen is not');
}

// 4. a frame without the arrival card between two with it still confirms the arrival
{
    const r = state(() => time);
    r.setFront(true);
    r.start('bier'); frame(r, eta, null);
    r.start('bier'); frame(r, null, null);
    r.start('bier'); frame(r, eta, null);
    assert.ok(r.snapshot().eta, 'confirmed across a frame without the card');
    assert.strictEqual(r.snapshot().code, 'live');
    r.start('bier'); frame(r, null, null);
    assert.strictEqual(r.snapshot().code, 'live', 'one frame without the card: still live, not "no-eta"');
    assert.ok(r.snapshot().eta.seen < time, 'the snapshot says when the card was last seen');
    console.log('ok   one frame without the arrival card does not reset it, and the status stays live');
}

// 5. a screen the car has not reported is not known; one it reported, or with guidance, is
{
    const r = state(() => time);
    assert.strictEqual(r.screenKnown(), false);
    r.setGuidance(true);
    assert.strictEqual(r.screenKnown(), true);
    r.setGuidance(false); r.setFront(true);
    assert.strictEqual(r.screenKnown(), true);
    console.log('ok   an unreported screen counts as unknown (looked at every 3 s until Waze shows)');
}

// 6. 0.6.0: a new turn after the last one was passed, or after a reroute, counts on its first picture
{
    const r = state(() => time);
    r.setFront(true);
    const see = (t) => { r.start('bier'); frame(r, null, t); return r.snapshot().turn; };
    see({ kind: 'right', distance: '60 m' }); see({ kind: 'right', distance: '30 m' });
    assert.strictEqual(see({ kind: 'right', distance: '10 m' }).distance, '10 m');
    const next = see({ kind: 'left', distance: '150 m' });
    assert.ok(next && next.kind === 'left' && next.distance === '150 m', 'just past a turn: the next one at once');
    see({ kind: 'left', distance: '140 m' });
    const reroute = see({ kind: 'straight', distance: '900 m' });
    assert.ok(reroute && reroute.kind === 'straight', 'a new route (900 m after 140 m): at once');
    const odd = see({ kind: 'right', distance: '850 m' });
    assert.strictEqual(odd, null, 'otherwise a different turn still needs a second picture');
    console.log('ok   a new turn after a bend or a reroute counts at once');
}
