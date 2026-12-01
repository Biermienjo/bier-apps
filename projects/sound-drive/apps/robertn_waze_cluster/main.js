// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu; screen and kit wiring Biermienjo/bier-apps 2026
'use strict';
/**
 * Bier Map - the control panel for the native waze-on-cluster tool, which puts the CarPlay or Android Auto map on
 * the instrument cluster. The map itself is the tool's: it stays whether this app runs or not.
 * 0.8.0: Maps on cluster's controls on one screen in the Bier style (screen.js), built with the sound-drive kit.
 */
const mgu = require('./kit/mgu');
const G = require('./kit/gauges');
const { WazeClusterControl } = require('./waze_cluster_control');
const { LogsControl } = require('./logs_control');
const { ProfileSync, sessionReader, FIELD } = require('./profile_sync');
const { profileBuilders } = require('./profile_proxy');
const { createScreen } = require('./screen');

const PROFILE_EVENT = 'currentUserOnChange';
const HIDE_SETTLE_MS = 800;     // moving between the app and a pop-up hides before it shows again

/* With or without the screen: the map settings per driver profile. */
function background({ app, log, signals }) {
    const control = new WazeClusterControl({ log });
    const logs = new LogsControl({ log });
    const profiles = new ProfileSync({ control, log, readProfile: sessionReader(profileBuilders(signals, log, FIELD, PROFILE_EVENT), log) });
    control.setWriteTarget(() => profiles.writeTarget(), (w) => profiles.confirmWrite(w), () => profiles.loading());
    control.on('refused', () => profiles.load());
    control.patch.on('connect', () => profiles.load());
    profiles.start();
    app.on('shutdown', () => { control.close(); logs.close(); profiles.stop(); });
    return { control, logs, profiles };
}

function start(ctx) {
    const { app, ui, log } = ctx;
    const screen = createScreen(ctx.background);
    let hideTimer = null;
    const visible = (shown) => {
        clearTimeout(hideTimer);
        hideTimer = null;
        if (shown) screen.setOpen(true);
        else hideTimer = setTimeout(() => screen.setOpen(false), HIDE_SETTLE_MS);
    };
    ui.onVisible((name, shown) => { if (name === 'MAIN') visible(shown); });
    app.on('shutdown', () => { clearTimeout(hideTimer); screen.setOpen(false); });
    try { ctx.hideButton('BTN_SHOW_ON'); } catch (e) { /* older kit */ }
    ui.onClick('BTN_SHOW_ON', () => screen.nextDisplay());
    ctx.loop('MAIN', 4, async () => {
        try {
            const cv = ctx.canvas(1600, 520);
            if (cv.chrome) G.frame(cv, ctx.theme(), ['Bier Map'], 0, []);
            screen.draw(cv);
            await ui.image('MAIN_GFX', cv);
        } catch (e) { log.error('draw: ' + (e && e.stack || e)); }
    });
    if (ui.isVisible('MAIN')) visible(true);
}

mgu.run({ background, start });
