'use strict';
/**
 * camframe.js - the Bier frame around the camera on the cluster (0.7.0): a graphite card with rounded corners, a bar
 * under the picture with the signalled side (an amber arrow and "Links" / "Rechts") and the three Bier stripes.
 *
 * The camera is the tool's video layer; the frame is still images over it (cluster-render's image layers, straight
 * alpha), which take no video buffer. The card is clear where the picture shows and covers the video's square corners.
 * It is sent as four strips around the window (about a third of the pixels of one picture of the whole card): top,
 * bottom (the bar, the only one that differs per side), left and right. Same class as the video, a higher z.
 *
 * 0.8.1: the strips exist only while the camera shows. The renderer's 16 MB of pixel memory is every app's ("the
 * service's pixel memory is full" on the car, 1 Dec 2026), and hidden layers keep theirs. Nothing is sent while
 * nothing changes. Node 8.
 */
const { Canvas } = require('./kit/canvas');
const { loadClient } = require('./kit/cluster_render');
const { PAD, BAR } = require('./camrect');

const R_OUT = 22, R_IN = 14;
const TILE = '#1c1c1e', WHITE = '#ffffff', AMBER = '#ff9f0a', STRIPES = ['#5fb4ff', '#1c69d4', '#e2001a'];
const TARGET = 'panel', KLASS = 'alert', Z = 1000;     // the video is alert z 990
const RETRY_MS = 30000;

/** How much of the pixel at (x, y) is inside a rounded rect (0..1, one pixel of smoothing). */
function inside(x, y, rx, ry, w, h, r) {
    const qx = Math.abs(x + 0.5 - (rx + w / 2)) - (w / 2 - r), qy = Math.abs(y + 0.5 - (ry + h / 2)) - (h / 2 - r);
    const d = Math.sqrt(Math.pow(Math.max(qx, 0), 2) + Math.pow(Math.max(qy, 0), 2)) + Math.min(Math.max(qx, qy), 0) - r;
    return d <= -0.5 ? 1 : d >= 0.5 ? 0 : 0.5 - d;
}

/** The whole card for the camera's rect r and a side: { w, h, d } RGBA, straight alpha. font: the label's. */
function draw(r, side, font) {
    const w = r.w + 2 * PAD, h = PAD + r.h + BAR;
    const cv = new Canvas(w, h);
    cv.clear(TILE);
    const left = side !== 'right', dir = left ? -1 : 1;
    const cy = PAD + r.h + BAR / 2;
    // the arrow at the signalled side's end of the bar, its name beside it
    const ax = left ? 32 : w - 32;
    cv.quad([[ax + dir * 15, cy], [ax, cy - 12], [ax, cy + 12], [ax + dir * 15, cy]], AMBER);
    cv.quad([[ax + 1, cy - 4], [ax - dir * 14, cy - 4], [ax - dir * 14, cy + 4], [ax + 1, cy + 4]], AMBER);
    cv.text(left ? 'Links' : 'Rechts', left ? ax + 28 : ax - 28, cy + 8, 22, WHITE,
        Object.assign({ align: left ? 'left' : 'right' }, font || { font: 'bold' }));
    // the stripes at the other end, where the frame is wide enough for both
    const sx = left ? w - 78 : 22;
    if (w >= 260) STRIPES.forEach((c, i) => {
        const x = sx + i * 18;
        cv.quad([[x, cy + 9], [x + 9, cy - 9], [x + 21, cy - 9], [x + 12, cy + 9]], c);
    });
    const d = Buffer.from(Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length));
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            // the window's middle is clear without working it out
            if (x >= PAD + R_IN && x < w - PAD - R_IN && y >= PAD + 1 && y < PAD + r.h - 1) { d[(y * w + x) * 4 + 3] = 0; continue; }
            const a = inside(x, y, 0, 0, w, h, R_OUT) * (1 - inside(x, y, PAD, PAD, r.w, r.h, R_IN));
            d[(y * w + x) * 4 + 3] = Math.round(a * 255);
        }
    }
    return { w, h, d };
}

/** The four strips of the card, in the card's own pixels. */
function strips(r) {
    const w = r.w + 2 * PAD, h = PAD + r.h + BAR, top = PAD + R_IN, bottom = PAD + r.h - R_IN;
    return {
        top: { x: 0, y: 0, w: w, h: top },
        bottom: { x: 0, y: bottom, w: w, h: h - bottom },
        left: { x: 0, y: top, w: PAD, h: bottom - top },
        right: { x: w - PAD, y: top, w: PAD, h: bottom - top },
    };
}
function crop(img, s) {
    const out = Buffer.alloc(s.w * s.h * 4);
    for (let y = 0; y < s.h; y++) img.d.copy(out, y * s.w * 4, ((s.y + y) * img.w + s.x) * 4, ((s.y + y) * img.w + s.x + s.w) * 4);
    return out;
}

class CamFrame {
    /** o: log, app, font() -> the label's font, load() (tests) */
    constructor(o) {
        this.log = o.log; this.app = o.app; this.font = o.font || (() => null); this.load = o.load || (() => loadClient({}));
        this.cr = null; this.ready = false; this.refs = null; this.key = ''; this.barSide = null;
        this.side = null; this.rect = null; this.failedAt = 0; this.alpha = 1;
        this.cards = {}; this.cardsKey = ''; this.warm = null;
    }
    /* 0.9.0: each side's card drawn once per place and kept (in the app's own memory, not the renderer's), so the
     * frame is there with the picture instead of being worked out pixel by pixel at each signal */
    _card(r, side) {
        const key = r.x + ',' + r.y + ',' + r.w + ',' + r.h;
        if (key !== this.cardsKey) { this.cards = {}; this.cardsKey = key; }
        if (!this.cards[side]) {
            const img = draw(r, side, this.font()), parts = strips(r), cut = {};
            Object.keys(parts).forEach((k) => { cut[k] = crop(img, parts[k]); });
            this.cards[side] = cut;
        }
        return this.cards[side];
    }
    _warm() {
        if (this.warm) return;
        this.warm = setTimeout(() => {
            this.warm = null;
            try { if (this.rect) { this._card(this.rect, 'left'); this._card(this.rect, 'right'); } } catch (e) { this.log.warn('frame: ' + e.message); }
        }, 300);
    }
    /** r: the camera's { x, y, w, h }. Connects ahead, so a show is quick; holds no layers by itself. */
    place(r) {
        const moved = !this.rect || r.x !== this.rect.x || r.y !== this.rect.y || r.w !== this.rect.w || r.h !== this.rect.h;
        this.rect = r;
        if (!this.cr) this._connect();
        if (moved) { this._apply(); this._warm(); }
    }
    /** side: 'left' | 'right' while the camera picture shows, else null. */
    show(side) {
        if (side === this.side) return;
        this.side = side;
        if (!this.cr) this._connect();
        this._apply();
    }
    /** 0..100, with the camera's fade. */
    opacity(a) {
        this.alpha = a / 100;
        if (!this.cr || !this.ready || !this.refs || !this.side) return;
        try { Object.keys(this.refs).forEach((k) => this.cr.set(this.refs[k], { opacity: this.alpha })); } catch (e) { this.log.warn('frame: ' + e.message); }
    }
    _connect() {
        if (this.failedAt && Date.now() - this.failedAt < RETRY_MS) return;
        const c = this.load();
        if (c.error) { this.failedAt = Date.now(); this.log.warn('frame: ' + c.text); return; }
        let cr;
        try { cr = new c.ClusterRender(this.app, c.sock); } catch (e) { this.failedAt = Date.now(); this.log.warn('frame: ' + e.message); return; }
        this.cr = cr; this.failedAt = 0;
        cr.on('ready', () => { if (this.cr !== cr) return; this.ready = true; this._apply(); });
        // the client makes its layers again by itself, with their pixels
        cr.on('disconnected', () => { if (this.cr === cr) this.ready = false; });
        cr.on('refused', (op, ref, reason) => { if (this.cr === cr) this.log.warn('frame: refused ' + (op || '?') + ': ' + (reason || '?')); });
        try { cr.connect(); } catch (e) { this.log.warn('frame: connect ' + e.message); }
    }
    _apply() {
        if (!this.cr || !this.ready) return;
        try {
            if (!this.side || !this.rect) { this._drop(); return; }      // its memory back to the other apps
            const r = this.rect, key = r.x + ',' + r.y + ',' + r.w + ',' + r.h;
            if (key !== this.key) this._make(r, key);
            if (this.side !== this.barSide) {                            // only the bar differs between the sides
                this.cr.pixels(this.refs.bottom, null, this._card(r, this.side).bottom);
                this.barSide = this.side;
            }
            Object.keys(this.refs).forEach((k) => this.cr.set(this.refs[k], { visible: true, opacity: this.alpha }));
        } catch (e) { this.log.warn('frame: ' + e.message); this._drop(); }
    }
    _make(r, key) {
        this._drop();
        const pixels = this._card(r, this.side), parts = strips(r), refs = this.refs = {};
        Object.keys(parts).forEach((k) => {
            const s = parts[k];
            const ref = this.cr.image({ target: TARGET, klass: KLASS, z: Z, exclusive: false, contend: true, visible: false,
                x: r.x - PAD + s.x, y: r.y - PAD + s.y, w: s.w, h: s.h, iw: s.w, ih: s.h, sampling: 'nearest', fps: 4,
                opacity: this.alpha });
            if (!ref) throw new Error('layer refused by the client');
            refs[k] = ref;                                      // kept at once: a later failure drops these too
            this.cr.pixels(ref, null, pixels[k]);
        });
        this.key = key; this.barSide = this.side;
    }
    _drop() {
        if (this.refs && this.cr) Object.keys(this.refs).forEach((k) => { try { this.cr.drop(this.refs[k]); } catch (e) { /* gone */ } });
        this.refs = null; this.key = ''; this.barSide = null;
    }
    close() {
        if (this.warm) { clearTimeout(this.warm); this.warm = null; }
        this._drop();
        if (this.cr) { try { this.cr.close(); } catch (e) { /* closing */ } }
        this.cr = null; this.ready = false;
    }
}

module.exports = { CamFrame, draw, strips, R_OUT, R_IN };
