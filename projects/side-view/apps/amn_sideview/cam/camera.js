'use strict';
/**
 * camera.js - Side View's camera (0.3.0): the left or right camera in the cluster while a turn signal is on.
 *
 * Two parts:
 *   - the camera unit, asked over SOME/IP (de.bmw.infotainment.video.cameraproxy.ICAM2Proxy, instance 1): attached
 *     once as an indirect client (clientAttach CLIENT_INDIRECT -> cookie), then changeState(cookie, { DR_ACTIVE,
 *     MODE_MOSAIK, perspective }) for a side (3 = the left camera alone, 4 = the right) and DR_STANDBY after it. The
 *     unit's interface catalogue (ICAM2Proxy extends CameraProxy) and Drive Recorder's view numbers, found on the car
 *     Nov 16 2026. On iDrive 7 the unit takes about 10 s after the attach to be ready, so the attach is made at start
 *     and kept while the app runs; it is given back (clientDetach) when the app stops or Camera is switched off.
 *   - the picture: the tool amn-sideview-cam (Robert Nisipeanu's waze-on-cluster with Side View's settings) decodes
 *     the camera unit's stream and draws it in the cluster's map area. Its control socket takes {"cmd":"cluster",
 *     "on":"0"|"1"}: on while a side is wanted, off as soon as it is not, whatever the stream does. It reports
 *     {"ev":"status","state":"showing"|"idle"|"starting"|"waiting"|"off"|"error",...} every second.
 *
 * Enum arguments go by name first (BMW's generator writes the names into the app's config), then as wire numbers.
 * Nothing throws out of here; every failure is a state the screen shows. Node 8.
 */
const net = require('net');
const fs = require('fs');
const { HudPause } = require('./hudpause');

const ICAM = 'de.bmw.infotainment.video.cameraproxy.ICAM2Proxy';
const SOCK = process.env.SIDEVIEW_CAM_SOCK || '/dev/shm/amn-sideview-cam/ctl.sock';
const VIEW = { left: 3, right: 4, front: 1 };   // 0.3.1: front = the 360 system's front camera, without a signal
const WIRE = { CLIENT_INDIRECT: 1, DR_STANDBY: 50, DR_ACTIVE: 51, MODE_MOSAIK: 50 };
const RECONNECT_MS = 5000, ATTACH_RETRY_MS = 10000;
// 0.5.2: the camera unit confirms a view in about 0.1 s (currentState). It restarts itself when the car is switched
// on (CAMERA_INITIALIZING, then DR_STANDBY / view 7, its rotating mosaic) and from then on ignored the claim made
// before: the cluster showed the mosaic (the "flicker"). A view not confirmed in CONFIRM_MS is asked again; after
// ASK_TRIES of those the claim is given back and a new one made.
const CONFIRM_MS = 2000, ASK_TRIES = 2, RECLAIM_MS = 10000;
// 0.6.0: without a signal the unit now rests in standby (no front camera), so standby right after a request is normal.
// It means a restart only after the unit had confirmed that request. A restart while idle shows as CAMERA_INITIALIZING
// that lasts (a change of view passes through it for a few ms): the claim is then made afresh once the unit is READY.
const RESTART_MS = 1000;
// 0.6.3: a layer the renderer refused is not asked again by the tool: off and on again after this
const REFUSED_RETRY_MS = 400;
// 0.8.0: the camera and its frame fade in and out together (opacity 0-100). Out: then the cluster off. 0.9.0: the fade
// in starts as the cluster is switched on, in 0.1 s: until then (0.8.0) the picture waited, invisible, for the tool's
// word that it shows, or 0.6 s, and the camera felt slow.
const FADE_STEP_MS = 40, FADE_IN_STEPS = 2, FADE_OUT_STEPS = 4;
// 0.5.4: the cluster shows the stream only while the unit shows a view we asked for: its own mosaic (after it restarts
// when the car is switched on) was the 2 s of flicker at start. A view change is confirmed in ~0.1 s; the picture
// goes off only after MISMATCH_MS of something else, so a normal switch never blanks.
const MISMATCH_MS = 350;
// 0.5.1: every cookie this app holds, kept where a reinstall cannot take it: a Store update may put the app in a new
// install folder (its data folder, with 0.4.1's cookie file, left behind), and the old claim then kept asking its view
// (the cluster flickered between two views, and the centre screen showed the camera unit's mosaic). /dev/shm is
// emptied only by a restart of the head unit, which is also when the camera unit forgets its clients.
const SHM_COOKIES = process.env.SIDEVIEW_COOKIES || '/dev/shm/amn-sideview-cookies';
// BMW's own camera screens (reverse, top / 360 view, side view, off-road, remote 3D): Side View never asks then
const PARKING = /^(TOPREARVIEW|SIDEVIEW|RFK|OFFROAD|REMOTE360|1|2|3|20|60)$/;
const errText = (e) => String(e && e.message || e).slice(0, 120);
const enumName = (v) => (v && typeof v === 'object' ? v.name || v.value : v);

class Camera {
    /** o: ctx (signals), log, enabled() -> bool */
    constructor(o) {
        this.ctx = o.ctx; this.log = o.log; this.enabled = o.enabled || (() => true);
        this.night = o.night || (() => false); this.sentLook = null;
        // 0.4.1: the cookie kept on disk, so a copy of the app stopped without giving the camera back (a Store update
        // kills it) has its attach given back by the next start: two clients asking two views made the cluster flicker
        this.cookieFile = o.cookieFile || null; this.staleDone = false;   // 0.4.0: the night look (black and white, bright highlights)
        this.px = null; this.pxErr = null; this.cookie = null; this.attaching = false; this.attachErr = null; this.attachAt = 0;
        this.state = null; this.ready = null; this.stream = null;          // the camera unit's currentState / cameraProxyState / streamInfo
        this.want = null; this.asked = null; this.askErr = null;           // the side wanted, the one last asked of the unit
        this.sock = null; this.sockUp = false; this.buf = ''; this.tool = null; this.toolAt = 0; this.sockErr = null;
        this.onAt = 0;
        this.askedAt = 0; this.askTries = 0; this.reclaimAt = 0;     // 0.5.2: the unit's confirmation of a view
        this.confirmed = false; this.initAt = 0; this.stale = false;
        this.rect = o.rect || (() => null); this.sentRect = null;     // 0.6.0: "X,Y,W,H" on the cluster panel
        // 0.6.3: the HUD's Waze map out of the way while the camera shows (two videos at most on the displays)
        this.pauseHud = o.pauseHud || (() => true); this.retry = null;
        this.onPicture = o.onPicture || (() => {}); this.picture = null;   // 0.7.0: the frame goes with the picture
        this.onAlpha = o.onAlpha || (() => {}); this.alpha = 0; this.aim = null; this.fadeTimer = null;
        // 0.9.0: which part of the picture a squarer camera keeps, and how long the last show took (ms from the signal)
        this.crop = o.crop || (() => 'off'); this.sentCrop = null; this.since = 0; this.timing = null;
        this.side = null;                                             // the side last put on the cluster
        this.hud = new HudPause({ log: o.log, onChange: () => this._cluster() });
    }

    start() {
        this._connect();
        this.timer = setInterval(() => { try { this._tick(); } catch (e) { this.log.warn('camera: tick ' + errText(e)); } }, 500);
        const sig = this.ctx.signals;
        if (!sig || !sig.watch) { this.pxErr = 'no SOME/IP in this app'; return; }
        sig.watch(ICAM, '1', {
            currentState: (v) => {
                const s = this._fmt(v); if (s !== this.state) this.log.info('camera unit: ' + s); this.state = s; this.stateRaw = v;
                // 0.6.0: the picture goes on the moment the unit shows our view, not on the next tick
                if (this._confirmed()) this.confirmed = true;
                this._cluster();
            },
            // 0.5.3: no reaction to CAMERA_INITIALIZING: every change of view passes through it for a few ms (0.5.2 took
            // that for a restart and claimed afresh on each switch: 4-6 black flashes). _confirm() alone decides.
            cameraProxyState: (v) => {
                const s = String(enumName(v)); if (s !== this.ready) this.log.info('camera unit state: ' + s); this.ready = s;
                if (!/INITIALIZING/.test(s)) this.initAt = 0; else if (!this.initAt) this.initAt = Date.now();
            },
            streamInfo: (v) => { if (v && typeof v === 'object') this.stream = v.imageWidth + 'x' + v.imageHeight + ' ' + v.framesPerSecond + ' fps'; },
        }, this.log, { pollMs: 2000 }).then((r) => {
            if (r.error || !r.proxy) { this.pxErr = r.error || 'not available'; this.log.warn('camera unit: ' + this.pxErr); return; }
            this.px = r.proxy; this.sub = r; this.pxErr = null;
            this.log.info('camera unit: connected (ICAM2Proxy)');
        }).catch((e) => { this.pxErr = errText(e); this.log.warn('camera unit: ' + this.pxErr); });
    }

    _fmt(v) {
        if (!v || typeof v !== 'object') return String(v);
        return enumName(v.application) + ' / ' + enumName(v.mode) + ' / ' + v.perspective;
    }

    /** side: 'left' | 'right' | null - called on every tick of the app. */
    set(side) {
        if (!this.enabled()) side = null;
        if (side === this.want) return;
        this.want = side;
        if (side) { this.since = Date.now(); this.timing = { unit: null, picture: null }; }
        this.log.info('camera: ' + (side ? 'want ' + side + ' (view ' + VIEW[side] + ')' : 'none'));
        if (!side) this._cluster();                          // off first: the HUD map's return needs the buffer
        this._hudWish();                                     // before any "on": the HUD map has to go first
        this._cluster();
        if (side) this.onAt = Date.now();
        this._ask();
    }

    /* ---------- the camera unit ---------- */
    _call(method, byName, byNumber) {
        const sig = this.ctx.signals;
        return sig.call(this.px, method, byName, 8000).catch((e) => {
            if (!byNumber) throw e;
            this.log.info('camera: ' + method + ' by name refused (' + errText(e) + '), as numbers');
            return sig.call(this.px, method, byNumber, 8000);
        });
    }
    _attach() {
        if (!this.px || this.cookie !== null || this.attaching || !this.enabled()) return;
        if (this.sub && !this.sub.available) return;              // the camera unit not offering its service yet
        if (!this.staleDone) {
            this.staleDone = true;
            const old = this._held();
            if (old.length) {
                this.attaching = true;
                this._giveBack(old).then(() => { this.attaching = false; this._attach(); });
                return;
            }
        }
        if (this.attachErr && Date.now() - this.attachAt < ATTACH_RETRY_MS) return;
        this.attaching = true; this.attachAt = Date.now();
        this._call('clientAttach', { type: 'CLIENT_INDIRECT' }, { type: WIRE.CLIENT_INDIRECT }).then((r) => {
            this.attaching = false;
            this.cookie = r && typeof r === 'object' ? r.cookie : r;
            this._hold(this.cookie, true);
            this.attachErr = null;
            this.log.info('camera: attached, cookie ' + this.cookie);
            this.asked = undefined;                              // ask again with the cookie
            this._ask();
        }, (e) => { this.attaching = false; this.attachErr = errText(e); this.log.warn('camera: attach ' + this.attachErr); });
    }
    /** The camera unit shows one of BMW's own camera screens (reversing, parking): hands off. */
    parking() { const v = this.stateRaw; return !!(v && typeof v === 'object' && PARKING.test(String(enumName(v.application)))); }
    _ask() {
        if (this.cookie === null || this.asking) return;
        const want = this.parking() ? null : this.want;
        if (want === this.asked) return;
        // standby only after a side was asked: nothing is sent at start, and nothing while BMW's camera screen has the unit
        if (!want && (this.asked === undefined || this.asked === null || this.parking())) { this.asked = null; return; }
        const view = want ? VIEW[want] : (VIEW[this.asked] || 3);
        const app = want ? 'DR_ACTIVE' : 'DR_STANDBY';
        const st = (a, m) => ({ cookie: this.cookie, desiredState: { application: a, mode: m, perspective: view } });
        this.asking = true; this.confirmed = false;
        this._call('changeState', st(app, 'MODE_MOSAIK'), st(WIRE[app], WIRE.MODE_MOSAIK)).then(() => {
            this.asking = false; this.asked = want; this.askErr = null; this.askedAt = Date.now();
            if (this._confirmed()) this.confirmed = true;
            this.log.info('camera: asked ' + app + ' / MODE_MOSAIK / ' + view);
            if (this.want !== want) this._ask();
        }, (e) => {
            this.asking = false; this.askErr = errText(e);
            this.log.warn('camera: changeState ' + this.askErr);
        });
    }
    /** The unit shows one of OUR views (any side we ask for, DR_ACTIVE): not its own standby mosaic. */
    _ours() {
        const v = this.stateRaw;
        if (!v || typeof v !== 'object') return false;
        const p = Number(v.perspective);
        return /^(DR_ACTIVE|51)$/.test(String(enumName(v.application))) && (p === 1 || p === 3 || p === 4);
    }
    /** 0.5.4: the cluster picture on while a side is wanted and the unit shows one of our views (off after MISMATCH_MS
     *  of anything else, so a switch between our views never blanks it). */
    _cluster() {
        const now = Date.now();
        let on = !!this.want && !this.parking() && this.hud.ready();
        if (on) {
            if (this._ours()) this.mismatchAt = 0;
            else if (!this.mismatchAt) this.mismatchAt = now;
            if (this.mismatchAt && now - this.mismatchAt > MISMATCH_MS) on = false;
            if (this.mismatchAt && this.clusterOn !== '1' ) on = false;     // never switched on before the unit shows ours
        }
        if (on) {
            this.side = this.want;
            this._timed('unit');
            this._sendCrop();                                  // before the picture goes on
            if (this.clusterOn !== '1') {
                this._fadeStop(); this._setAlpha(0);          // invisible until its fade in
                if (this._send({ cmd: 'cluster', on: '1' })) {
                    this.clusterOn = '1';
                    this.heard = false;                       // a status from before is of the layer before
                    this._fade(100);
                }
            } else if (this.aim === 0) this._fade(100);       // wanted again while fading out
        } else if (this.clusterOn !== '0') {
            // a signal gone fades out; anything else (BMW's own camera screen, another view, the first word) cuts
            if (this.clusterOn === '1' && !this.want && this.alpha > 0 && !this.parking()) { if (this.aim !== 0) this._fade(0); }
            else this._off();
        }
        this._picture();
    }
    _off() {
        this._fadeStop();
        if (this._send({ cmd: 'cluster', on: '0' })) this.clusterOn = '0';
        this._picture();
    }
    _setAlpha(a) {
        this.alpha = a;
        this._send({ cmd: 'opacity', v: String(a) });
        try { this.onAlpha(a); } catch (e) { this.log.warn('camera: fade ' + errText(e)); }
    }
    _fadeStop() {
        if (this.fadeTimer) { clearInterval(this.fadeTimer); this.fadeTimer = null; }
        this.aim = null;
    }
    /** To opacity 100 or 0 from where it is; at 0 the cluster goes off. */
    _fade(to) {
        if (this.aim === to || (this.aim === null && this.alpha === to)) return;
        this._fadeStop();
        this.aim = to;
        const step = (to ? 1 : -1) * Math.ceil(100 / (to ? FADE_IN_STEPS : FADE_OUT_STEPS));
        const tick = () => {
            const a = Math.max(0, Math.min(100, this.alpha + step));
            this._setAlpha(a);
            if (a !== to) return;
            this._fadeStop();
            if (!to) this._off();
        };
        this.fadeTimer = setInterval(tick, FADE_STEP_MS);
        tick();
    }
    /** 'left' | 'right' while that camera's picture is on the cluster, else null; told on change. */
    _picture() {
        const p = this.clusterOn === '1' && this.sockUp && this.heard && this.tool && this.tool.state === 'showing' ? this.want || this.side : null;
        if (p === this.picture) return;
        this.picture = p;
        if (p) this._timed('picture');
        try { this.onPicture(p); } catch (e) { this.log.warn('camera: picture ' + errText(e)); }
        if (p && this.want && this.aim !== 100 && this.alpha < 100) this._fade(100);
    }
    _timed(what) {
        if (this.since && this.timing && this.timing[what] === null) {
            this.timing[what] = Date.now() - this.since;
            this.log.info('camera: ' + (what === 'unit' ? 'the unit shows our view' : 'the picture shows') + ' after ' + this.timing[what] + ' ms');
        }
    }
    /** 'left' | 'right' | 'off', to the tool when it changes. */
    _sendCrop() {
        const v = this.crop(this.want);
        if (v !== this.sentCrop && this._send({ cmd: 'crop', v: v })) this.sentCrop = v;
    }
    /** The unit shows the view last asked (currentState: DR_ACTIVE and its perspective). */
    _confirmed() {
        const v = this.stateRaw;
        if (!v || typeof v !== 'object' || !this.asked) return false;
        return /^(DR_ACTIVE|51)$/.test(String(enumName(v.application))) && Number(v.perspective) === VIEW[this.asked];
    }
    /** 0.5.2: a view not confirmed in CONFIRM_MS is asked again; ASK_TRIES of those and the claim is made afresh. */
    _confirm() {
        if (!this.want || !this.asked || this.asked !== this.want || this.asking || this.cookie === null || this.parking()) return;
        if (!/READY/.test(String(this.ready))) return;                   // the unit asleep or busy (car off): nothing to judge
        if (this._confirmed()) { this.askTries = 0; return; }
        // 0.5.4: the unit back in its own standby (after a restart it ignores the earlier claim): claim afresh now
        const v = this.stateRaw;
        if (this.confirmed && v && typeof v === 'object' && /^(DR_STANDBY|50)$/.test(String(enumName(v.application))) && Date.now() - this.askedAt > 400
            && Date.now() - (this.reclaimAt || 0) >= RECLAIM_MS) {
            this.reclaimAt = Date.now();
            this._reclaim('the unit went back to its standby');
            return;
        }
        if (Date.now() - this.askedAt < CONFIRM_MS) return;
        this.askTries = (this.askTries || 0) + 1;
        if (this.askTries <= ASK_TRIES) {
            this.log.info('camera: ' + this.asked + ' not confirmed by the unit (it shows ' + this.state + '): asking again');
            this.asked = undefined; this._ask();
            return;
        }
        if (Date.now() - (this.reclaimAt || 0) < RECLAIM_MS) { this.askTries = 0; return; }
        this.reclaimAt = Date.now();
        this._reclaim('the unit ignores it');
    }
    /** Give the claim back and make a new one (then the wanted view is asked with it). */
    _reclaim(why) {
        this.askTries = 0;
        if (this.cookie === null || this.attaching) return;
        const c = this.cookie;
        this.log.info('camera: claim ' + c + ' made afresh (' + why + ')');
        this.cookie = null; this.asked = undefined;
        this.attaching = true;
        this._giveBack([c]).then(() => { this.attaching = false; this.attachErr = null; this._attach(); });
    }
    /** The cookies a copy of this app attached and did not give back (both files; 0.4.1's held one). */
    _held() {
        const out = [];
        const add = (v) => { const n = Number(v); if (String(v).trim() !== '' && n >= 0 && n % 1 === 0 && out.indexOf(n) < 0) out.push(n); };
        try { String(fs.readFileSync(SHM_COOKIES, 'utf8')).split(/[\s,]+/).forEach(add); } catch (e) { /* none */ }
        if (this.cookieFile) { try { add(fs.readFileSync(this.cookieFile, 'utf8')); } catch (e) { /* none */ } }
        return out;
    }
    /** Note a cookie as held (on) or given back (off), in both files. */
    _hold(c, on) {
        const list = this._held().filter((n) => n !== c).concat(on ? [c] : []);
        try { fs.writeFileSync(SHM_COOKIES, list.join(' ') + '\n'); } catch (e) { /* /dev/shm not writable: the data folder only */ }
        if (this.cookieFile) {
            try { if (on) fs.writeFileSync(this.cookieFile, String(c)); else if (Number(fs.readFileSync(this.cookieFile, 'utf8')) === c) fs.unlinkSync(this.cookieFile); } catch (e) { /* none */ }
        }
    }
    /** An earlier copy's claims: each first put on standby (a claim still asking a view is what flickers), then detached. */
    _giveBack(cookies) {
        return cookies.reduce((p, c) => p.then(() => {
            const st = (a, m) => ({ cookie: c, desiredState: { application: a, mode: m, perspective: 1 } });
            return this._call('changeState', st('DR_STANDBY', 'MODE_MOSAIK'), st(WIRE.DR_STANDBY, WIRE.MODE_MOSAIK))
                .then(() => this.log.info('camera: earlier claim ' + c + ' put on standby'), (e) => this.log.info('camera: earlier claim ' + c + ' standby: ' + errText(e)))
                .then(() => this.ctx.signals.call(this.px, 'clientDetach', { cookie: c }, 3000))
                .then(() => this.log.info('camera: earlier claim ' + c + ' given back'), (e) => this.log.info('camera: earlier claim ' + c + ': ' + errText(e)))
                .then(() => this._hold(c, false));
        }), Promise.resolve());
    }
    release() {
        this._off();
        if (this.cookie === null || !this.px) return Promise.resolve();
        const c = this.cookie;
        this.cookie = null; this.asked = undefined;
        return this.ctx.signals.call(this.px, 'clientDetach', { cookie: c }, 3000)
            .then(() => { this.log.info('camera: given back (cookie ' + c + ')'); this._hold(c, false); }, (e) => this.log.warn('camera: detach ' + errText(e)));
    }

    /* ---------- the tool's control socket ---------- */
    _connect() {
        if (this.sock) return;
        let s;
        try { s = this.sock = net.connect(SOCK); } catch (e) { this.sockErr = errText(e); this.sock = null; return; }
        s.setEncoding('utf8');
        s.on('connect', () => {
            this.sockUp = true; this.sockErr = null; this.buf = '';
            this.log.info('camera tool: connected');
            this.sentRect = null; this.place(); this.sentCrop = null;
            this.clusterOn = null; this._cluster();
            this.sentLook = null;
        });
        s.on('data', (d) => {
            this.buf += d;
            let i;
            while ((i = this.buf.indexOf('\n')) >= 0) {
                const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m && m.ev === 'status') {
                    if (!this.tool || this.tool.state !== m.state) this.log.info('camera tool: ' + m.state + (m.reason ? ' (' + m.reason + ')' : ''));
                    this.tool = m; this.toolAt = Date.now(); this.heard = true;
                    if (m.state === 'error' && this.clusterOn === '1') this._refused();
                    this._picture();
                } else if (m && m.ev === 'log' && /warn|error|stream|decod|avb/i.test(String(m.line))) this.log.info('camera tool log: ' + String(m.line).slice(0, 200));
            }
        });
        const gone = (why) => {
            if (this.sock !== s) return;
            if (this.sockUp || !this.sockErr) this.log.info('camera tool: ' + why);
            this.sock = null; this.sockUp = false; this.sockErr = why; this.tool = null;
            this._fadeStop(); this.clusterOn = null; this._picture();
        };
        s.on('error', (e) => gone(e.code === 'ENOENT' ? 'not installed' : e.code === 'ECONNREFUSED' ? 'not running' : errText(e)));
        s.on('close', () => gone(this.sockErr || 'closed'));
    }
    _send(msg) {
        if (!this.sock || !this.sockUp) return false;
        try { this.sock.write(JSON.stringify(msg) + '\n'); return true; } catch (e) { return false; }
    }

    _tick() {
        if (!this.sock && Date.now() - (this.sockTry || 0) > RECONNECT_MS) { this.sockTry = Date.now(); this._connect(); }
        const look = this.night() ? '1' : '0';
        if (this.sockUp && look !== this.sentLook && this._send({ cmd: 'look', on: look })) { this.sentLook = look; this.log.info('camera: look ' + (look === '1' ? 'night' : 'normal')); }
        this.place();
        if (this.enabled()) { this._attach(); this._restarted(); this._ask(); this._confirm(); }
        else if (this.cookie !== null) this.release();
        this._hudWish();
        this._cluster();
    }

    _hudWish() { this.hud.want(!!this.want && !this.parking() && !!this.pauseHud()); }
    /** 0.6.3: the tool's layer refused or lost: the cluster off, and on again (_cluster) a moment later. */
    _refused() {
        if (this.retry) return;
        this.retry = setTimeout(() => {
            this.retry = null;
            if (!this.want || this.clusterOn !== '1' || !this.tool || this.tool.state !== 'error') return;
            if (this._send({ cmd: 'cluster', on: '0' })) { this.clusterOn = '0'; this._cluster(); }
        }, REFUSED_RETRY_MS);
    }

    /** 0.6.0: the camera's place and size on the cluster, sent to the tool when it changes. */
    place() {
        const r = this.rect();
        if (r && r !== this.sentRect && this._send({ cmd: 'rect', rect: r })) this.sentRect = r;
    }
    /** 0.6.0: the camera unit restarted while nothing was asked of it: the old claim would be ignored. */
    _restarted() {
        if (this.initAt && Date.now() - this.initAt >= RESTART_MS && !this.want) this.stale = true;
        if (this.stale && this.cookie !== null && !this.attaching && /READY/.test(String(this.ready))) {
            this.stale = false;
            this._reclaim('the unit restarted');
        }
    }

    /** True while the picture is on the cluster (the tool says so). */
    showing() { return !!(this.tool && this.tool.state === 'showing' && Date.now() - this.toolAt < 3000); }

    /** The status row: { kind: 'on'|'wait'|'off'|'error', text }. */
    view() {
        if (!this.enabled()) return { kind: 'off', text: 'Off in Settings' };
        if (!this.sockUp) return { kind: 'error', text: 'Camera tool ' + (this.sockErr || 'connecting') };
        if (this.pxErr) return { kind: 'error', text: 'Camera unit: ' + this.pxErr };
        if (!this.px) return { kind: 'wait', text: 'Connecting to the camera unit' };
        if (this.sub && !this.sub.available) return { kind: 'wait', text: 'Camera unit not offered yet' };
        if (this.attachErr) return { kind: 'error', text: 'Attach: ' + this.attachErr };
        if (this.cookie === null) return { kind: 'wait', text: 'Attaching to the camera unit' };
        if (this.askErr) return { kind: 'error', text: 'Ask: ' + this.askErr };
        const t = this.tool ? this.tool.state : '?';
        if (this.parking()) return { kind: 'off', text: "BMW's camera screen has the cameras" };
        const why = this.tool && this.tool.state === 'error' && this.tool.reason ? ' · ' + this.tool.reason : '';
        if (this.want) return { kind: t === 'showing' ? 'on' : 'wait', text: this.want + ': ' + t + why + (this.stream ? ' · ' + this.stream : '') };
        return { kind: 'on', text: 'Ready · ' + (this.ready || 'unit ?') };
    }
    /** Lines for the camera page. */
    lines() {
        return [
            'Camera tool: ' + (this.sockUp ? 'connected · ' + (this.tool ? this.tool.state + (this.tool.reason ? ' (' + this.tool.reason + ')' : '') : 'no status yet') : (this.sockErr || 'connecting')),
            'Camera unit: ' + (this.px ? 'connected' : this.pxErr || 'connecting') + ' · ' + (this.ready || '?'),
            'Attached: ' + (this.cookie !== null ? 'cookie ' + this.cookie : this.attachErr || (this.attaching ? 'attaching' : 'no')),
            'Asked: ' + (this.asked ? this.asked + ' (view ' + VIEW[this.asked] + ')' : this.asked === null ? 'standby' : '-') + (this.askErr ? ' · ' + this.askErr : ''),
            'Unit now: ' + (this.state || '-') + (this.stream ? ' · ' + this.stream : ''),
        ];
    }
    /** Stop: the claim given back (standby first if a view is asked), the tool told. A promise, done in at most ms. */
    close(ms) {
        if (this.timer) { clearInterval(this.timer); this.timer = null; }
        if (this.retry) { clearTimeout(this.retry); this.retry = null; }
        this._off();
        const hudBack = this.hud.close();
        let p = Promise.resolve();
        if (this.cookie !== null && this.px && this.asked) {
            const c = this.cookie, view = VIEW[this.asked] || 1;
            const st = (a, m) => ({ cookie: c, desiredState: { application: a, mode: m, perspective: view } });
            p = this._call('changeState', st('DR_STANDBY', 'MODE_MOSAIK'), st(WIRE.DR_STANDBY, WIRE.MODE_MOSAIK)).catch(() => null);
        }
        p = p.then(() => this.release()).catch(() => null).then(() => {
            if (this.sock) { try { this.sock.destroy(); } catch (e) { /* closing */ } this.sock = null; }
        });
        return Promise.race([Promise.all([p, hudBack]), new Promise((r) => setTimeout(r, ms || 2000))]);
    }
}

module.exports = { Camera, VIEW };
