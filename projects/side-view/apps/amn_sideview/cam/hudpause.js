'use strict';
/**
 * hudpause.js - the Waze map on the HUD paused while the camera is on the cluster (0.6.3).
 *
 * The cluster and the HUD together hold two videos (cluster-render: "too many video buffers on the display"). With
 * waze-on-cluster's map on both, the camera was refused (on the car, 1 Dec 2026; with the HUD map off it showed). So
 * while a side is shown the HUD map is switched off over waze-on-cluster's control socket, and back on after it,
 * only when we switched it off. The command is the running service's only: the saved map settings are the Maps
 * app's and are not written.
 *
 * The socket takes one client at a time (a second one gets reason "busy" and is closed), so each command is its own
 * short connection: wait for the status line the new owner gets, send, close. The camera never waits on a HUD map
 * that cannot be reached. A flag file remembers a map we switched off, so a restarted app switches it back on.
 * Nothing throws out of here. Node 8.
 */
const net = require('net');
const fs = require('fs');

const SOCK = process.env.SIDEVIEW_WOC_SOCK || '/dev/shm/waze-on-cluster/ctl.sock';
const FLAG = process.env.SIDEVIEW_HUD_FLAG || '/dev/shm/amn-sideview-hud-paused';
const ANSWER_MS = 600;        // a status line this late: given up for now
const RESTORE_MS = 800;       // after the camera is asked off, so its video buffer is free again (and blinks do not flap)
const PAUSE_RETRY_MS = 300, RESTORE_RETRY_MS = 1000;

class HudPause {
    /** o: log, onChange() - called when ready() may have changed */
    constructor(o) {
        this.log = o.log; this.onChange = o.onChange || (() => {});
        this.held = false;            // we switched the HUD map off and have not switched it back on
        this.wanted = false;          // the camera is wanted: the HUD map should be off
        this.tried = false;           // for this wish, one attempt has ended: the camera goes on whatever it said
        this.busy = null;             // the command under way (a promise)
        this.timer = null; this.note = ''; this.closed = false;
        try { fs.statSync(FLAG); this.held = true; } catch (e) { /* not paused by an earlier copy */ }
        if (this.held) this._later(0);
    }
    /** The camera may go on the cluster. */
    ready() { return !this.wanted || this.held || this.tried; }

    want(on) {
        on = !!on;
        if (on === this.wanted || this.closed) return;
        this.wanted = on; this.tried = false;
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        if (on) this._run();
        else this._later(RESTORE_MS);
    }
    _later(ms) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => { this.timer = null; this._run(); }, ms);
    }
    /** One step toward the wish; runs again by itself while the HUD map is not as wished. */
    _run() {
        if (this.busy || this.closed) return;
        const pause = this.wanted;
        if (pause ? this.held : !this.held) { if (pause) this.onChange(); return; }
        this.busy = this._command(pause).then((r) => {
            this.busy = null;
            if (r.ok) {
                if (r.sent) { this.held = pause; this._flag(pause); this.log.info('hud map: ' + (pause ? 'paused for the camera' : 'back on')); }
                this.note = '';
            } else if (r.why !== this.note) { this.note = r.why; this.log.info('hud map: ' + r.why); }
            if (this.wanted) { this.tried = true; this.onChange(); }
            if (this.closed) return;
            if (this.wanted !== pause) { if (this.wanted) this._run(); else if (this.held) this._later(RESTORE_MS); return; }
            // not done: again while it matters (a map that is not there at all needs no retry)
            if (!r.ok && r.why !== 'no map tool') this._later(pause ? PAUSE_RETRY_MS : RESTORE_RETRY_MS);
        });
    }
    /** pause: the HUD map off if it is on; else on again. Resolves { ok, sent, why }, never rejects. */
    _command(pause) {
        return new Promise((resolve) => {
            let s, buf = '', done = false, timer = null;
            const end = (r) => {
                if (done) return; done = true;
                if (timer) clearTimeout(timer);
                if (s) { try { s.end(); } catch (e) { /* gone */ } }
                resolve(r);
            };
            try { s = net.connect(SOCK); } catch (e) { s = null; end({ ok: false, why: e.message }); return; }
            timer = setTimeout(() => end({ ok: false, why: 'no answer from the map tool' }), ANSWER_MS);
            s.setEncoding('utf8');
            s.on('error', (e) => end({ ok: false, why: e.code === 'ENOENT' ? 'no map tool' : e.code || e.message }));
            s.on('close', () => end({ ok: false, why: 'the map tool closed' }));
            s.on('data', (d) => {
                if (done) return;
                buf += d;
                let i;
                while (!done && (i = buf.indexOf('\n')) >= 0) {
                    let m = null;
                    try { m = JSON.parse(buf.slice(0, i)); } catch (e) { /* not ours */ }
                    buf = buf.slice(i + 1);
                    if (!m || m.ev !== 'status') continue;
                    if (m.reason === 'busy') { end({ ok: false, why: 'the map tool is in use (Maps app open)' }); return; }
                    if (pause && Number(m.hud) !== 1) { end({ ok: true, sent: false }); return; }
                    s.write(JSON.stringify({ cmd: 'hud', on: pause ? '0' : '1' }) + '\n', () => end({ ok: true, sent: true }));
                    return;
                }
            });
        });
    }
    _flag(on) {
        try { if (on) fs.writeFileSync(FLAG, '1'); else fs.unlinkSync(FLAG); } catch (e) { /* /dev/shm only: a head unit restart restores the map anyway */ }
    }
    /** The app stops: the HUD map back on now. */
    close() {
        this.wanted = false; this.closed = true;
        if (this.timer) { clearTimeout(this.timer); this.timer = null; }
        return Promise.resolve(this.busy).then(() => {
            if (!this.held) return null;
            return this._command(false).then((r) => { if (r.ok) { this.held = false; this._flag(false); this.log.info('hud map: back on'); } });
        });
    }
}

module.exports = { HudPause, RESTORE_MS };
