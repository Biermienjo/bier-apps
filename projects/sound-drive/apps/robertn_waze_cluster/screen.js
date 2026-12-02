// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * screen.js - Bier Map's screen in the Bier style (0.8.0, kit/bierui.js): the controls of upstream's two menu pages,
 * on pages Map, HUD, CarPlay, Android and Logs. Every word of state, and whether a control can act now, comes from
 * waze_cluster_control.js as before; this only draws it and passes presses on. What changes the head unit (patch,
 * remove the patch, restart) takes two taps: a touchscreen is brushed more easily than a list row is pressed.
 * Node 8.
 */
const UI = require('./kit/bierui');
const qrcodegen = require('./qrcodegen');
const { ZOOM_STEP, SHOWN_ON } = require('./waze_cluster_control');

const CONFIRM_MS = 5000;
const SHOW = [['cluster', 'Cluster'], ['hud', 'HUD'], ['both', 'Cluster and HUD'], ['off', 'Off']];
const PAGES = [['map', 'Map', 'Map'], ['hud', 'HUD', 'Map on the head-up display'], ['carplay', 'CarPlay', 'CarPlay'],
    ['aa', 'Android', 'Android Auto'], ['logs', 'Logs', 'Logs']];

const ICONS = {
    map: (cv, cx, cy, c) => { cv.line(cx - 14, cy + 12, cx - 4, cy - 12, 3, c); cv.line(cx - 4, cy - 12, cx + 5, cy + 12, 3, c); cv.line(cx + 5, cy + 12, cx + 14, cy - 12, 3, c); },
    hud: (cv, cx, cy, c) => { cv.roundRect(cx - 15, cy - 12, 30, 18, 5, c); cv.roundRect(cx - 12, cy - 9, 24, 12, 3, UI.C.rail); cv.line(cx - 17, cy + 13, cx + 17, cy + 13, 3, c); },
    carplay: (cv, cx, cy, c) => { cv.roundRect(cx - 10, cy - 15, 20, 30, 5, c); cv.roundRect(cx - 7, cy - 11, 14, 20, 2, UI.C.rail); },
    aa: (cv, cx, cy, c) => { cv.line(cx, cy - 14, cx - 13, cy + 12, 4, c); cv.line(cx, cy - 14, cx + 13, cy + 12, 4, c); },
    logs: (cv, cx, cy, c) => [-9, 0, 9].forEach((o) => { cv.circle(cx - 11, cy + o, 2.6, c); cv.line(cx - 5, cy + o, cx + 14, cy + o, 3, c); }),
};

/** o: control (WazeClusterControl), logs (LogsControl), profiles (ProfileSync), now() */
function createScreen(o) {
    const { control, logs, profiles } = o;
    const clock = o.now || Date.now;
    let page = 'map', armed = null, open = false, qr = { url: null, code: null };
    const logsFollow = () => { if (open && page === 'logs') logs.open(); else logs.close(); };

    function go(id) {
        if (id === page) return;
        page = id; armed = null; logsFollow();
    }
    /** The screen shown or hidden: the tools' sockets are only held while it shows; the tools keep running. */
    function setOpen(shown) {
        if (shown === open) return;
        open = shown; armed = null;
        if (shown) { control.open(); profiles.load(); } else control.close();
        logsFollow();
    }

    /* A pill that is grey and takes no tap while it cannot act. */
    function act(cv, key, x, y, w, h, label, enabled, run, on) {
        if (enabled) { UI.button(cv, key, x, y, w, h, label, run, on); return; }
        cv.roundRect(x, y, w, h, h / 2, on ? UI.C.accentDim : '#1f1f22');
        UI.text(cv, UI.fit(cv, label, 19, w - 20, UI.B), x + w / 2, y + h / 2 + 7, 19, UI.C.faint, { align: 'center', bold: true });
    }
    /* An act that must be tapped twice. */
    function twice(cv, key, x, y, w, h, label, enabled, run) {
        const waiting = armed && armed.key === key && clock() < armed.until;
        act(cv, key, x, y, w, h, waiting ? 'Tap again to confirm' : label, enabled, () => {
            if (armed && armed.key === key && clock() < armed.until) { armed = null; run(); }
            else armed = { key, until: clock() + CONFIRM_MS };
        }, waiting && enabled);
    }
    /* A tick that is grey while it cannot be changed. */
    function tick(cv, key, x, y, label, on, enabled, run) {
        if (enabled) { UI.toggle(cv, key, x, y, label, on, run); return; }
        const w = cv.textWidth(label, 20, UI.B) + 96;
        cv.roundRect(x, y, w, 52, 26, '#1f1f22');
        UI.text(cv, label, x + 24, y + 33, 20, UI.C.faint, { bold: true });
        cv.roundRect(x + w - 62, y + 13, 46, 26, 13, UI.C.track);
        cv.circle(on ? x + w - 29 : x + w - 49, y + 26, 10, UI.C.faint);
    }
    const line = (cv, s, x, y, w, size, color, bold) => UI.text(cv, UI.fit(cv, s, size, w, bold ? UI.B : UI.M), x, y, size, color || UI.C.text, { bold: !!bold });

    /* Whether Bier Cockpit's Bier Cluster design owns the cluster map right now. Cockpit refreshes a marker
     * file every 2 s while it does; one older than 6 s (app closed, car off) counts as gone. The controller
     * is upstream's byte for byte, so this lives here and not there. */
    function cockpitOwnsMap() {
        try {
            const marker = JSON.parse(require('fs').readFileSync('/dev/shm/bier-cockpit-map-host', 'utf8'));
            return !!marker && marker.mode === 'bier_cluster' && Date.now() - Number(marker.at) < 6000;
        } catch (e) {
            return false;
        }
    }

    function mapPage(cv, x, y, w) {
        UI.card(cv, x, y, w, 132);
        line(cv, 'Show the map on', x + 28, y + 40, w - 56, 22, UI.C.dim, true);
        const owned = cockpitOwnsMap();
        const each = (w - 56 - 36) / 4, can = control.canChooseShownOn() && !owned, shown = control.shownOn();
        SHOW.forEach((s, i) => act(cv, 'show_' + s[0], x + 28 + i * (each + 12), y + 60, each, 54, s[1], can, () => control.showOn(s[0]), shown === s[0]));
        UI.card(cv, x, y + 148, w, 188);
        if (owned) line(cv, 'Bier Cockpit is placing the map now', x + w / 2, y + 40, w / 2 - 28, 19, UI.C.amber, true);
        line(cv, control.mapText(), x + 28, y + 192, w - 56, 28, UI.C.text, true);
        tick(cv, 'guide', x + 28, y + 212, "Hide BMW's turn box", control.hideGuidance() === true && !control.guidanceUnavailable(),
            control.hideGuidance() !== null && !control.guidanceUnavailable() && control.clusterOn() !== false, () => control.toggleGuidance());
        tick(cv, 'own', x + 28, y + 274, 'Own settings for this driver', profiles.ownShown() === true, profiles.canChooseOwn(),
            () => { profiles.setOwn(!profiles.own); });
        if (control.ownSettings === true && profiles.unreadable()) line(cv, "Driver profile can't be read", x + w / 2, y + 306, w / 2 - 40, 19, UI.C.amber);
    }

    function hudPage(cv, x, y, w) {
        const adjust = control.canChangeHudSize(), step = control.hudSizeStep(), half = (w - 20) / 2;
        UI.card(cv, x, y, half, 336);
        line(cv, control.hudText(), x + 28, y + 44, half - 56, 26, UI.C.text, true);
        line(cv, control.hudSizeText(), x + 28, y + 102, half - 56, 22, UI.C.dim);
        const by = (d) => () => { const s = control.hudSizeStep(); if (s !== null) control.setHudSizeStep(s + d); };
        act(cv, 'size_minus', x + 28, y + 120, (half - 68) / 2, 56, 'Smaller', adjust && step !== null, by(-1));
        act(cv, 'size_plus', x + 40 + (half - 68) / 2, y + 120, (half - 68) / 2, 56, 'Larger', adjust && step !== null, by(1));
        tick(cv, 'keep', x + 28, y + 214, "Keep over BMW's pop-ups", control.hudKeepShown() === true, control.canKeepHud(), () => control.toggleHudKeep());
        const px = x + half + 20, bw = 150, bh = 62, mid = px + half / 2 - bw / 2;
        UI.card(cv, px, y, half, 336);
        line(cv, control.hudPositionText(), px + 28, y + 44, half - 56, 22, UI.C.text, true);
        act(cv, 'move_up', mid, y + 76, bw, bh, 'Up', adjust, () => control.moveHud('up'));
        act(cv, 'move_left', mid - bw - 12, y + 150, bw, bh, 'Left', adjust, () => control.moveHud('left'));
        act(cv, 'move_centre', mid, y + 150, bw, bh, 'Centre', control.canCentreHud(), () => control.centreHud(), true);
        act(cv, 'move_right', mid + bw + 12, y + 150, bw, bh, 'Right', adjust, () => control.moveHud('right'));
        act(cv, 'move_down', mid, y + 224, bw, bh, 'Down', adjust, () => control.moveHud('down'));
    }

    function carplayPage(cv, x, y, w) {
        UI.card(cv, x, y, w, 336);
        line(cv, control.statusText(), x + 28, y + 48, w - 56, 28, UI.C.text, true);
        line(cv, control.mapText(), x + 28, y + 90, w - 56, 22, UI.C.dim);
        line(cv, control.wifiText(), x + 28, y + 132, w - 56, 22, UI.C.text);
        line(cv, control.wifiHint(), x + 28, y + 162, w - 56, 19, UI.C.amber);
        twice(cv, 'cp_patch', x + 28, y + 196, 360, 60, 'Patch', control.canEnable(), () => control.enableMap());
        twice(cv, 'cp_remove', x + 404, y + 196, 360, 60, 'Remove patch', control.canDisable(), () => control.disableMap());
        line(cv, 'The patch changes the head unit. Each needs two taps.', x + 28, y + 296, w - 56, 18, UI.C.dim);
    }

    function aaPage(cv, x, y, w) {
        UI.card(cv, x, y, w, 336);
        line(cv, control.aaStatusText(), x + 28, y + 48, w - 56, 28, UI.C.text, true);
        twice(cv, 'aa_patch', x + 28, y + 76, 360, 56, 'Patch', control.canEnableAa(), () => control.enableAa());
        twice(cv, 'aa_remove', x + 404, y + 76, 360, 56, 'Remove patch', control.canDisableAa(), () => control.disableAa());
        line(cv, control.zoomText(), x + 28, y + 180, 500, 22, UI.C.text);
        act(cv, 'zoom_out', x + 28, y + 198, 240, 52, 'Zoom out', control.canZoom(-ZOOM_STEP), () => control.zoom(-ZOOM_STEP));
        act(cv, 'zoom_in', x + 284, y + 198, 240, 52, 'Zoom in', control.canZoom(ZOOM_STEP), () => control.zoom(ZOOM_STEP));
        tick(cv, 'card', x + 28, y + 266, control.cardText(), control.cardHidden() === true, control.canToggleCard(), () => control.toggleCard());
    }

    function drawQr(cv, url, x, y, side) {
        if (qr.url !== url) qr = { url, code: url ? qrcodegen.QrCode.encodeText(url, qrcodegen.QrCode.Ecc.MEDIUM) : null };
        if (!qr.code) return;
        const n = qr.code.size + 8, k = Math.floor(side / n), off = Math.floor((side - k * n) / 2) + 4 * k;
        cv.fillRect(x, y, side, side, '#ffffff');
        for (let my = 0; my < qr.code.size; my++) for (let mx = 0; mx < qr.code.size; mx++) {
            if (qr.code.getModule(mx, my)) cv.fillRect(x + off + mx * k, y + off + my * k, k, k, '#000000');
        }
    }

    function logsPage(cv, x, y, w) {
        const left = w - 320;
        UI.card(cv, x, y, left - 16, 336);
        act(cv, 'capture', x + 28, y + 20, 250, 52, control.captureButtonText(), control.canCapture(), () => control.capture());
        line(cv, control.captureText(), x + 296, y + 54, left - 340, 21);
        act(cv, 'logs_save', x + 28, y + 86, 250, 52, 'Save logs', logs.canSave(), () => logs.save());
        line(cv, logs.statusText(), x + 296, y + 120, left - 340, 21);
        line(cv, logs.urlText(), x + 28, y + 172, left - 72, 19, UI.C.dim);
        logs.rows().forEach((row, i) => line(cv, row, x + 28, y + 206 + i * 28, left - 72, 18));
        UI.card(cv, x + left, y, 320, 336);
        if (logs.url()) drawQr(cv, logs.url(), x + left + 30, y + 20, 260);
        line(cv, logs.url() ? 'Scan on a phone on the car hotspot' : 'No address yet', x + left + 20, y + 312, 280, 17, UI.C.dim);
    }

    const BODY = { map: mapPage, hud: hudPage, carplay: carplayPage, aa: aaPage, logs: logsPage };

    function draw(cv) {
        const area = UI.area(cv);
        cv.fillRect(0, 0, 1600, 520 + (cv.extra || 0), UI.C.bg);
        const x = UI.rail(cv, area, PAGES.map((p) => [p[0], p[1], ICONS[p[0]]]), page, go, 82);
        const w = area.right - x, top = area.y + 66;
        UI.text(cv, PAGES.find((p) => p[0] === page)[2], x + 4, area.y + 36, 28, UI.C.text, { bold: true });
        const restart = control.restartText();
        if (control.restartNeeded() || control.restartRequested()) {
            twice(cv, 'restart', area.right - 320, area.y, 320, 52, 'Restart head unit', control.canRestart(), () => control.requestRestart());
        }
        if (restart) line(cv, restart, area.right - 760, area.y + 34, 420, 19, UI.C.amber);
        BODY[page](cv, x, top, w);
        const tool = (up) => (up ? [UI.C.green, 'Connected'] : [UI.C.amber, 'Not connected']);
        const render = tool(control.connectedRender()), patch = tool(control.connectedPatch());
        UI.chips(cv, x, area.bottom - 44, area.right, [['Map tool', render[0], render[1]], ['Patch tool', patch[0], patch[1]]]);
    }

    /** The one bar button of a screen without touch: the next display in turn. */
    function nextDisplay() {
        const at = SHOWN_ON.indexOf(control.shownOn());
        control.showOn(SHOWN_ON[(at + 1) % SHOWN_ON.length]);
    }

    return { draw, go, setOpen, nextDisplay, page: () => page };
}

module.exports = { createScreen, PAGES, CONFIRM_MS };
