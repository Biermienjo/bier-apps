'use strict';
/**
 * black_boxes.js - up to four black boxes between the Waze map and everything drawn over it, so readouts and cards
 * stay readable (0.10.0, Biermienjo/bier-apps). On the HUD black gives no light: the map is simply gone there.
 *
 * Layers: cluster-render class "content" (the map's class, a higher z), so every "overlay" layer (Cockpit's readouts,
 * Bier Route's cards) and "alert" layer (Bier View's camera) stays on top. A box is only there while the map is
 * drawn on its screen: without the map it would only hide what is BMW's, such as its speed. Each box is a 4 x 4 black
 * image stretched to its size, about 130 bytes of the renderer's shared pixel memory, and exists only while shown.
 * Nothing is sent while nothing changes. Its own renderer connection; nothing throws out of here. Node 8.
 */
const SCREENS = { hud: { w: 800, h: 480, name: 'Head-up display' }, panel: { w: 1920, h: 720, name: 'Instrument cluster' } };
const COUNT = 4;
const TARGET_CLASS = 'content', Z = 5, SIDE = 4;
const MOVE = 10, GROW_W = 20, GROW_H = 10, MIN_W = 20, MIN_H = 20;
// where a new box starts. HUD: its visible window is x 120-680, y 100-380; box 1 behind Cockpit's upper-left
// readouts, box 2 upper right, box 3 over BMW's speed (to find out whether it can be covered), off by default
const DEFAULTS = [
    { on: true, screen: 'hud', x: 130, y: 100, w: 280, h: 100 },
    { on: true, screen: 'hud', x: 410, y: 110, w: 260, h: 140 },
    { on: false, screen: 'hud', x: 130, y: 310, w: 260, h: 70 },
    { on: false, screen: 'panel', x: 348, y: 300, w: 300, h: 150 },   // 0.13.1: over BMW's speed (Cockpit's own speed sits at 356, 314, 252 x 116)
];

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? Math.round(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Box i (0-3) as saved over its default, held inside its screen. values: the app's settings values. */
function box(values, i) {
    const d = DEFAULTS[i], saved = (values && values.blackBoxes && values.blackBoxes[i]) || {};
    const screen = SCREENS[saved.screen] ? saved.screen : d.screen;
    const s = SCREENS[screen];
    const w = clamp(num(saved.w, d.w), MIN_W, s.w), h = clamp(num(saved.h, d.h), MIN_H, s.h);
    return {
        on: typeof saved.on === 'boolean' ? saved.on : d.on, screen: screen, w: w, h: h,
        x: clamp(num(saved.x, d.x), 0, s.w - w), y: clamp(num(saved.y, d.y), 0, s.h - h),
    };
}
function boxes(values) { return DEFAULTS.map((d, i) => box(values, i)); }

/** 0.13.1: the map is on the cluster: Cockpit hosts it (FullView) or waze-on-cluster shows it itself (Center Small Map,
 *  Pure Stock Map), where BMW's own speed is under it and a box of ours can cover it. r: the OverlayRenderer. */
function mapOnCluster(r) { return !!(r && (r.isMapHostedLive() || r.wazeShowing)); }

/** One press on the menu: returns the new blackBoxes array. what: on, screen, left, right, up, down, wider,
 *  narrower, taller, lower, reset. */
function change(values, i, what) {
    const all = boxes(values), b = Object.assign({}, all[i]);
    if (what === 'on') b.on = !b.on;
    else if (what === 'screen') {
        b.screen = b.screen === 'hud' ? 'panel' : 'hud';
        const d = b.screen === DEFAULTS[i].screen ? DEFAULTS[i] : (b.screen === 'hud' ? DEFAULTS[0] : DEFAULTS[3]);
        b.x = d.x; b.y = d.y; b.w = d.w; b.h = d.h;
    } else if (what === 'left') b.x -= MOVE;
    else if (what === 'right') b.x += MOVE;
    else if (what === 'up') b.y -= MOVE;
    else if (what === 'down') b.y += MOVE;
    else if (what === 'wider') b.w += GROW_W;
    else if (what === 'narrower') b.w -= GROW_W;
    else if (what === 'taller') b.h += GROW_H;
    else if (what === 'lower') b.h -= GROW_H;
    else if (what === 'reset') Object.assign(b, DEFAULTS[i]);
    all[i] = b;
    return boxes({ blackBoxes: all });              // held inside the screen, so a press back moves at once
}

function status(values, i) {
    const b = box(values, i);
    return ['Box ' + (i + 1) + ' of ' + COUNT + ': ' + (b.on ? 'ON' : 'OFF') + ' on ' + SCREENS[b.screen].name,
        'X ' + b.x + '  Y ' + b.y + '  |  ' + b.w + ' x ' + b.h + ' px'];
}

class BlackBoxes {
    /** o: log, create() -> a connected-to-be renderer client (on, connect, image, pixels, set, drop, close) */
    constructor(o) {
        this.log = o.log; this.create = o.create;
        this.cr = null; this.ready = false; this.layers = [null, null, null, null];
        this.wanted = [null, null, null, null]; this.failed = false;
    }
    /** shown: { hud, panel }: the map is drawn there now. */
    update(values, shown) {
        const enabled = !values || values.enabled !== false;
        this.wanted = boxes(values).map((b) => (enabled && b.on && shown && shown[b.screen] ? b : null));
        if (!this.cr && !this.failed && this.wanted.some(Boolean)) this._connect();
        this._apply();
    }
    _connect() {
        try {
            const cr = this.cr = this.create();
            cr.on('ready', () => { if (this.cr === cr) { this.ready = true; this._apply(); } });
            cr.on('disconnected', () => { if (this.cr === cr) this.ready = false; });
            cr.on('refused', (op, ref, reason) => this.log.warn('black boxes: refused ' + (op || '?') + ': ' + (reason || '?')));
            cr.connect();
        } catch (e) { this.failed = true; this.cr = null; this.log.warn('black boxes: ' + (e.message || e)); }
    }
    _apply() {
        if (!this.cr || !this.ready) return;
        this.wanted.forEach((b, i) => {
            try {
                const l = this.layers[i];
                const key = b ? [b.screen, b.x, b.y, b.w, b.h].join(',') : '';
                if (l && (!b || l.screen !== b.screen)) { this.cr.drop(l.ref); this.layers[i] = null; }
                if (!b) return;
                if (!this.layers[i]) {
                    const ref = this.cr.image({ target: b.screen, klass: TARGET_CLASS, z: Z, x: b.x, y: b.y, w: b.w, h: b.h,
                        iw: SIDE, ih: SIDE, sampling: 'nearest', fps: 1, visible: true, contend: false, yield: true });
                    if (!ref) return;
                    const black = Buffer.alloc(SIDE * SIDE * 4);
                    for (let p = 3; p < black.length; p += 4) black[p] = 255;
                    this.layers[i] = { ref: ref, screen: b.screen, key: key };
                    this.cr.pixels(ref, null, black);
                } else if (this.layers[i].key !== key) {
                    this.cr.set(this.layers[i].ref, { x: b.x, y: b.y, w: b.w, h: b.h });
                    this.layers[i].key = key;
                }
            } catch (e) { this.log.warn('black boxes: ' + (e.message || e)); }
        });
    }
    close() {
        if (this.cr) { try { this.cr.close(); } catch (e) { /* closing */ } }
        this.cr = null; this.ready = false; this.layers = [null, null, null, null];
    }
}

module.exports = { BlackBoxes, boxes, box, change, status, mapOnCluster, DEFAULTS, COUNT };
