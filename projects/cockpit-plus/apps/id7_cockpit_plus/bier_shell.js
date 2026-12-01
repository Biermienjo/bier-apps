'use strict';
/**
 * bier_shell.js - Bier Cockpit's full screen in the Bier style (0.12.0, kit/bierui.js).
 *
 * main.js was written for iDrive menus and talks to them with a handful of calls: onClick, cells (two status lines),
 * text, checked, enabled, open and onVisible. The shell answers exactly those and draws the pages of bier_menu.js on
 * one canvas, so what Cockpit does stays as it was. The kit's own "Settings" list is the fallback where the screen
 * takes no touch. Node 8.
 */
const UI = require('./kit/bierui');
const G = require('./kit/gauges');
const MENU = require('./bier_menu');

const W = 1600, H = 520, ROW = 56;
const RAIL = [['MAIN', 'Overview'], ['GENERAL', 'General'], ['CLUSTER', 'Cluster'], ['HUD', 'HUD'], ['LAYOUT', 'Layout'], ['DIAG', 'Diagnose']];
const PARENT = { UNITS: 'GENERAL', ALERTS: 'GENERAL', COCKPIT_NAV: 'CLUSTER', LAYOUT_POS: 'LAYOUT', BLACK_BOXES: 'LAYOUT', MOVE_DATA: 'LAYOUT' };
const LAYOUT_PAGE = { title: 'Layout', rows: [] };
const LAYOUT_CARDS = [
    ['BTN_HUD_DATA', 'Move readouts', 'Every HUD and cluster readout, one by one'],
    ['BTN_HUD_BOXES', 'Black boxes', 'Up to four boxes between the map and the data'],
    ['BTN_LAYOUT_POS', 'Cockpit positions', 'Turn card, arrival time, speed and gear'],
];
/** Pages with a pad of arrows: the button ids each arrow presses, and the buttons beside it. */
const PADS = {
    MOVE_DATA: { status: 'DATA_STATUS', pad: ['DATA_UP', 'DATA_LEFT', 'DATA_RESET', 'DATA_RIGHT', 'DATA_DOWN'],
        side: [['DATA_PREVIOUS', 'Previous'], ['DATA_NEXT', 'Next'], ['DATA_DEMO', 'Example'], ['DATA_RESET_ALL', 'Reset all']] },
    BLACK_BOXES: { status: 'BOX_STATUS', pad: ['BOX_UP', 'BOX_LEFT', 'BOX_RESET', 'BOX_RIGHT', 'BOX_DOWN'],
        side: [['BOX_NEXT', 'Next box'], ['BOX_ON', 'On / off'], ['BOX_SCREEN', 'HUD / cluster'], ['BOX_NARROWER', 'Narrower'],
            ['BOX_WIDER', 'Wider'], ['BOX_LOWER', 'Less tall'], ['BOX_TALLER', 'Taller']] },
    LAYOUT_POS: { status: 'POS_STATUS', settings: ['posTarget', 'posStep'],
        pad: ['BTN_POS_UP', 'BTN_POS_LEFT', 'BTN_POS_RESET_ONE', 'BTN_POS_RIGHT', 'BTN_POS_DOWN'],
        side: [['BTN_POS_RESET_ALL', 'Reset all']] },
};

/* ---------- a setting's value, and one step through its values ---------- */
function values(item) {
    if (item.type === 'choice') return (item.options || []).map((o) => o[0]);
    return item.steps || [];
}
function valueText(item, value) {
    if (item.type === 'choice') { const o = (item.options || []).find((x) => String(x[0]) === String(value)); return o ? o[1] : String(value); }
    return String(value) + (item.unit ? ' ' + item.unit : '');
}
/** The value one step (-1 or 1) from the current one: a choice goes round, a number stops at its ends. */
function step(item, value, by) {
    const list = values(item);
    if (!list.length) return value;
    let i = list.findIndex((v) => String(v) === String(value));
    if (i < 0) {                                                  // a number between two steps
        i = list.findIndex((v) => v > value);
        i = i < 0 ? list.length : i;
        if (by > 0) i -= 1;
    }
    const next = i + by;
    if (item.type === 'choice') return list[(next + list.length) % list.length];
    return list[Math.max(0, Math.min(list.length - 1, next))];
}

function wrap(cv, s, size, width, max) {
    const words = String(s || '').split(/\s+/).filter(Boolean), out = [];
    let line = '';
    words.forEach((w) => {
        const n = line ? line + ' ' + w : w;
        if (!line || cv.textWidth(n, size, UI.M) <= width) line = n; else { out.push(line); line = w; }
    });
    if (line) out.push(line);
    if (out.length > max) { out[max - 1] = UI.fit(cv, out.slice(max - 1).join(' '), size, width, UI.M); out.length = max; }
    return out;
}

const icon = {
    MAIN: (cv, x, y, c) => { cv.arc(x, y, 10, 14, -130, 130, c); cv.line(x, y, x + 7, y - 7, 3, c); },
    GENERAL: (cv, x, y, c) => { [-9, 0, 9].forEach((o, i) => { cv.line(x - 14, y + o, x + 14, y + o, 3, c); cv.circle(x + (i - 1) * 7, y + o, 4, c); }); },
    CLUSTER: (cv, x, y, c) => { cv.strokeRoundRect(x - 17, y - 11, 34, 22, 7, 3, c); cv.line(x - 7, y + 3, x, y - 4, 3, c); },
    HUD: (cv, x, y, c) => { cv.strokeRoundRect(x - 15, y - 13, 30, 18, 4, 3, c); cv.line(x - 17, y + 13, x + 17, y + 13, 3, c); },
    LAYOUT: (cv, x, y, c) => { cv.line(x - 15, y, x + 15, y, 3, c); cv.line(x, y - 15, x, y + 15, 3, c); },
    DIAG: (cv, x, y, c) => { cv.line(x - 16, y, x - 7, y, 3, c); cv.line(x - 7, y, x - 2, y - 11, 3, c); cv.line(x - 2, y - 11, x + 5, y + 10, 3, c); cv.line(x + 5, y + 10, x + 9, y, 3, c); cv.line(x + 9, y, x + 16, y, 3, c); },
};

/** o: ctx (the kit's), preview() -> { w, h, name, rects: [{ x, y, w, h, on, selected }] } | null by page */
function createShell(o) {
    const ctx = o.ctx, real = ctx.ui, settings = ctx.settings, log = ctx.log;
    const handlers = {}, status = {}, texts = {}, checks = {}, seen = [];
    let page = 'MAIN', scroll = 0, shown = false;

    const emit = (name, on) => seen.forEach((fn) => { try { fn(name, on); } catch (e) { log.error('screen ' + name + ': ' + (e.stack || e)); } });
    function go(next) {
        if (next === page) return;
        const was = page;
        page = next; scroll = 0;
        if (shown) { emit(was, false); emit(next, true); }
    }
    function press(id) {
        const fn = handlers[id];
        if (!fn) { log.warn('screen: no action for ' + id); return; }
        try { fn({ row: 0 }); } catch (e) { log.error('screen ' + id + ': ' + (e.stack || e)); }
    }
    const ui = {
        onClick(id, fn) { handlers[id] = fn; },
        cells(name, row, cells) { status[name] = [cells.Text1stRow || '', cells.Text2ndRow || '']; },
        text(name, s) { texts[name] = s; },
        checked(name, v) { checks[name] = !!v; },
        enabled() {},
        open(name) { go(name); },
        onVisible(fn) { seen.push(fn); },
    };

    function settingRow(cv, key, x, y, w) {
        const item = settings.item(key);
        if (!item) return;
        const value = settings.get(key);
        UI.card(cv, x, y, w, ROW - 6);
        UI.text(cv, UI.fit(cv, item.label || key, 20, w - 620, UI.B), x + 24, y + 32, 20, UI.C.text, { bold: true });
        if (item.type === 'bool') {
            UI.toggle(cv, 'set_' + key, x + w - 150, y - 1, value !== false && !!value ? 'On' : 'Off', !!value, () => settings.set(key, !settings.get(key)));
            return;
        }
        const bw = 64, vx = x + w - 560;
        UI.button(cv, 'set_' + key + '_prev', vx, y + 4, bw, 42, '<', () => settings.set(key, step(item, settings.get(key), -1)));
        UI.button(cv, 'set_' + key + '_next', x + w - bw - 8, y + 4, bw, 42, '>', () => settings.set(key, step(item, settings.get(key), 1)));
        UI.text(cv, UI.fit(cv, valueText(item, value), 19, 400, UI.M), vx + (560 - 8) / 2, y + 32, 19, UI.C.text, { align: 'center' });
    }

    function listPage(cv, def, x, top, w, bottom) {
        const rows = def.rows, per = Math.max(1, Math.floor((bottom - top) / ROW));
        const pagesN = Math.max(1, Math.ceil(rows.length / per));
        scroll = Math.max(0, Math.min(pagesN - 1, scroll));
        if (pagesN > 1) {
            const right = x + w;
            UI.button(cv, 'page_up', right - 330, top - 64, 100, 46, 'Up', () => { scroll = Math.max(0, scroll - 1); });
            UI.text(cv, (scroll + 1) + ' / ' + pagesN, right - 170, top - 34, 20, UI.C.dim, { align: 'center', bold: true });
            UI.button(cv, 'page_down', right - 110, top - 64, 110, 46, 'Down', () => { scroll = Math.min(pagesN - 1, scroll + 1); });
        }
        rows.slice(scroll * per, scroll * per + per).forEach((row, i) => {
            const y = top + i * ROW;
            if (row.setting) settingRow(cv, row.setting, x, y, w);
            else if (row.button) {
                UI.card(cv, x, y, w, ROW - 6);
                UI.text(cv, UI.fit(cv, texts[row.button] || row.label, 20, w - 220, UI.B), x + 24, y + 32, 20, UI.C.text, { bold: true });
                UI.button(cv, 'go_' + row.button, x + w - 160, y + 4, 152, 42, 'Open', () => press(row.button));
            } else if (row.check) {
                UI.card(cv, x, y, w, ROW - 6);
                UI.text(cv, UI.fit(cv, row.label, 20, w - 220, UI.B), x + 24, y + 32, 20, UI.C.dim, { bold: true });
                UI.text(cv, checks[row.check] ? 'Now charging' : 'Automatic', x + w - 32, y + 32, 19, checks[row.check] ? UI.C.green : UI.C.faint, { align: 'right' });
            }
        });
    }

    function statusCard(cv, id, x, y, w, h, title, lines) {
        UI.card(cv, x, y, w, h);
        const s = status[id] || [title, '-'];
        UI.text(cv, UI.fit(cv, s[0], 21, w - 48, UI.B), x + 24, y + 34, 21, UI.C.text, { bold: true });
        wrap(cv, s[1], 17, w - 48, lines || 1).forEach((l, i) => UI.text(cv, l, x + 24, y + 62 + i * 22, 17, UI.C.dim));
    }

    function mainPage(cv, x, top, w, bottom) {
        statusCard(cv, 'STATUS_SUMMARY', x, top, w, 90, 'Bier Cockpit');
        const each = (w - 32) / 3, y = top + 106, h = bottom - y - 66;
        [['TAB_GENERAL', 'General'], ['TAB_CLUSTER', 'Instrument cluster'], ['TAB_HUD', 'Head-up display']].forEach((c, i) => {
            const cx = x + i * (each + 16);
            UI.card(cv, cx, y, each, h);
            UI.text(cv, c[1], cx + 24, y + 40, 24, UI.C.text, { bold: true });
            const line = (status[c[0]] || ['', '-'])[1].split('|').map((s) => s.trim()).filter(Boolean);
            line.slice(0, Math.max(1, Math.floor((h - 130) / 26))).forEach((l, k) => UI.text(cv, UI.fit(cv, l, 18, each - 48, UI.M), cx + 24, y + 76 + k * 26, 18, UI.C.dim));
            UI.button(cv, 'main_' + c[0], cx + 20, y + h - 62, each - 40, 48, 'Open', () => press(c[0]), true);
        });
        UI.button(cv, 'main_layout', x, bottom - 52, each, 50, 'Layout and black boxes', () => go('LAYOUT'));
        UI.button(cv, 'diag_BTN_DIAG', x + each + 16, bottom - 52, each, 50, 'Live data and diagnostics', () => press('BTN_DIAG'));
    }

    function layoutPage(cv, x, top, w, bottom) {
        const each = (w - 32) / 3;
        LAYOUT_CARDS.forEach((c, i) => {
            const cx = x + i * (each + 16);
            UI.card(cv, cx, top, each, bottom - top);
            UI.text(cv, c[1], cx + 24, top + 48, 26, UI.C.text, { bold: true });
            wrap(cv, c[2], 18, each - 48, 3).forEach((l, k) => UI.text(cv, l, cx + 24, top + 90 + k * 26, 18, UI.C.dim));
            UI.button(cv, 'layout_' + c[0], cx + 20, bottom - 76, each - 40, 56, 'Open', () => press(c[0]), true);
        });
    }

    function padPage(cv, name, x, top, w, bottom) {
        const pad = PADS[name];
        statusCard(cv, pad.status, x, top, w, 78, MENU[name].title);
        let y = top + 90;
        (pad.settings || []).forEach((key) => { settingRow(cv, key, x, y, w); y += ROW; });
        const s = Math.min(74, Math.floor((bottom - y - 16) / 3)), g = 8;
        const at = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]], names = ['Up', 'Left', 'Reset', 'Right', 'Down'];
        pad.pad.forEach((id, i) => UI.button(cv, 'pad_' + id, x + at[i][0] * (s + 34 + g), y + 4 + at[i][1] * (s + g), s + 34, s, names[i], () => press(id), i === 2));
        const sx = x + 3 * (s + 34 + g) + 30, sw = 180;
        pad.side.forEach((b, i) => UI.button(cv, 'side_' + b[0], sx + (i % 2) * (sw + 10), y + 4 + Math.floor(i / 2) * 56, sw, 48, b[1], () => press(b[0])));
        const seenAt = o.preview ? o.preview(name) : null;
        if (!seenAt) return;
        const px = sx + 2 * sw + 40, pw = x + w - px;
        if (pw < 220) return;
        const ph = Math.min(bottom - y - 34, Math.round(pw * seenAt.h / seenAt.w)), k = Math.min(pw / seenAt.w, ph / seenAt.h);
        UI.card(cv, px, y + 4, seenAt.w * k, seenAt.h * k);
        seenAt.rects.forEach((r) => {
            const color = r.selected ? UI.C.accent : r.on ? '#55585e' : '#303236';
            cv.fillRect(px + r.x * k, y + 4 + r.y * k, Math.max(3, r.w * k), Math.max(3, r.h * k), color);
        });
        UI.text(cv, UI.fit(cv, seenAt.name, 16, seenAt.w * k, UI.M), px, y + 4 + seenAt.h * k + 24, 16, UI.C.dim);
    }

    function alertsPage(cv, x, top, w) {
        statusCard(cv, 'ALERT_PREVIEW_STATUS', x, top, w, 90, 'Alert preview');
        const rows = MENU.ALERTS.rows.filter((r) => r.button), each = (w - 48) / 4;
        rows.forEach((r, i) => UI.button(cv, 'alert_' + r.button, x + (i % 4) * (each + 16), top + 110 + Math.floor(i / 4) * 76, each, 60, r.label, () => press(r.button)));
    }

    function diagPage(cv, x, top, w, bottom) {
        MENU.DIAG.rows.filter((r) => r.button).forEach((r, i) => UI.button(cv, 'diag_' + r.button, x + i * 436, top, 420, 48, texts[r.button] || r.label, () => press(r.button)));
        const rows = MENU.DIAG.rows.filter((r) => r.status), h = 96, from = top + 62;
        const per = Math.max(1, Math.floor((bottom - from) / h)), n = Math.ceil(rows.length / per);
        scroll = Math.max(0, Math.min(n - 1, scroll));
        UI.button(cv, 'page_up', x + w - 330, top, 100, 46, 'Up', () => { scroll = Math.max(0, scroll - 1); });
        UI.text(cv, (scroll + 1) + ' / ' + n, x + w - 170, top + 30, 20, UI.C.dim, { align: 'center', bold: true });
        UI.button(cv, 'page_down', x + w - 110, top, 110, 46, 'Down', () => { scroll = Math.min(n - 1, scroll + 1); });
        rows.slice(scroll * per, scroll * per + per).forEach((r, i) => statusCard(cv, r.status, x, from + i * h, w, h - 8, r.label, 2));
    }

    function draw(cv) {
        const area = UI.area(cv);
        cv.fillRect(0, 0, W, H + (cv.extra || 0), UI.C.bg);
        const parent = PARENT[page] || page;
        const x = UI.rail(cv, area, RAIL.map((r) => [r[0], r[1], icon[r[0]]]), parent, (p) => {
            if (p === 'GENERAL') press('TAB_GENERAL'); else if (p === 'CLUSTER') press('TAB_CLUSTER'); else if (p === 'HUD') press('TAB_HUD');
            else if (p === 'DIAG') press('BTN_DIAG'); else go(p);
        }, 68);
        const w = area.right - x, top = area.y + 66, bottom = area.bottom;
        let tx = x;
        if (PARENT[page]) { UI.button(cv, 'back', tx, area.y, 120, 50, 'Back', () => go(PARENT[page])); tx += 136; }
        tx += UI.toggle(cv, 'tg_enabled', tx, area.y, 'Cockpit', settings.get('enabled') !== false, () => settings.set('enabled', settings.get('enabled') === false)) + 20;
        const def = page === 'LAYOUT' ? LAYOUT_PAGE : MENU[page] || MENU.MAIN;
        UI.text(cv, page === 'MAIN' ? 'Overview' : def.title, tx + 4, area.y + 34, 26, UI.C.text, { bold: true });
        if (page === 'MAIN') mainPage(cv, x, top, w, bottom);
        else if (page === 'LAYOUT') layoutPage(cv, x, top, w, bottom);
        else if (PADS[page]) padPage(cv, page, x, top, w, bottom);
        else if (page === 'ALERTS') alertsPage(cv, x, top, w);
        else if (page === 'DIAG') diagPage(cv, x, top, w, bottom);
        else listPage(cv, def, x, top, w, bottom);
    }

    return {
        ui,
        /** Draws the screen while it is shown; call once main.js has set up its actions. */
        start() {
            try { ctx.hideButton('BTN_BAR_ENABLE'); } catch (e) { /* older kit */ }
            real.onClick('BTN_BAR_ENABLE', () => settings.set('enabled', settings.get('enabled') === false));
            real.onVisible((name, on) => {
                if (name !== 'MAIN' || on === shown) return;
                shown = on;
                emit(page, on);
            });
            ctx.loop('MAIN', 4, async () => {
                try {
                    if (!shown) { shown = true; emit(page, true); }      // drawn: it is on screen
                    const cv = ctx.canvas(W, H);
                    if (cv.chrome) G.frame(cv, ctx.theme(), ['Bier Cockpit'], 0, []);
                    draw(cv);
                    await real.image('MAIN_GFX', cv);
                } catch (e) { log.error('screen: ' + (e && e.stack || e)); }
            });
        },
        draw, press, go, page: () => page,
    };
}

module.exports = { createShell, step, valueText, PADS, RAIL, PARENT };
