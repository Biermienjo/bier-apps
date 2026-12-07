'use strict';

const WIDTH = 12, HEIGHT = 16;
const GLYPHS = '0123456789:,.·ETAarrivalhdminokms';
const AREAS = {
    dashboard: [[284, 414, 680, 452]],
    // 0.6.1: the trip row reaches further right with hours ("1:24 hr · 127 km" ends near x 310)
    fullscreen: [[120, 386, 330, 423], [120, 427, 345, 460]],
};
const TURNS = {
    dashboard: [[826, 74, 878, 130], [892, 76, 1080, 126]],
    fullscreen: [[128, 30, 182, 94], [200, 40, 330, 84]],
};
const LEFT = ['001000000000', '011000000000', '111111100000', '111111111000',
    '011000011100', '001000001100', '000000000110', '000000000010', '000000000011',
    '000000000011', '000000000011', '000000000011', '000000000011', '000000000011',
    '000000000011', '000000000011'];
// 'straight': the up arrow of "continue" cards, learned from this car's iPhone (frames of 1 Dec 2026)
const STRAIGHT = ['000001100000', '000111111000', '011111111110', '111111111111', '000011100000', '000011100000', '000011100000', '000011100000',
    '000011100000', '000011100000', '000011100000', '000011100000', '000011100000', '000011100000', '000011100000', '000001100000'];
// the same arrow with a flat head, which Waze draws on some roads (a highway; frames of 1 Dec 2026)
const STRAIGHT_FLAT = '001111111100111111111111111111111111000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000000011110000';
const ARROWS = { left: LEFT.join(''), right: LEFT.map(row => [...row].reverse().join('')).join(''), straight: [STRAIGHT.join(''), STRAIGHT_FLAT] };
const arrowCost = (glyph, ref) => (Array.isArray(ref) ? Math.min(...ref.map(r => shapeCost(glyph, r))) : shapeCost(glyph, ref));

const FORK_ROUTE = [
    '000000111111','000000011111','000000011111','000001111111','000011110011','000111000000','011110000000','111100000000',
    '111000000000','110000000000','110000000000','110000000000','110000000000','110000000000','110000000000','110000000000',
];
const FORK_BOTH = [
    '000000111111','000000111111','111000011111','111000111111','111011110111','111111100011','111110000000','111100000000',
    '111000000000','111000000000','111000000000','111000000000','111000000000','111000000000','111000000000','111000000000',
];
const LANE_UP = [
    '000001110000','000111111000','011111111111','111111111111','000011110000','000011110000','000001110000','000001110000',
    '000001110000','000001110000','000001110000','000001110000','000001110000','000001110000','000001110000','000001100000',
];
const LANE_UP_RIGHT = [
    '000100000000','011110000000','111111000000','111111100000','001100001000','001100001100','001100001110','001111111111',
    '001111111111','001111001111','001110001110','001100001100','001100000000','001100000000','001100000000','001100000000',
];
const mirrored = rows => rows.map(row => [...row].reverse().join('')).join('');
const FORKS = {
    'fork-right': [FORK_ROUTE.join(''), FORK_BOTH.join('')],
    'fork-left': [mirrored(FORK_ROUTE), mirrored(FORK_BOTH)],
};
const LANE_SHAPES = {
    left: LEFT.join(''), right: mirrored(LEFT), straight: LANE_UP.join(''),
    'straight-right': LANE_UP_RIGHT.join(''), 'straight-left': mirrored(LANE_UP_RIGHT),
};
const shapeCost = (glyph, ref) => glyph.pixels.reduce(
    (sum, p, i) => sum + Math.abs(p - Number(ref[i])), 0) / (WIDTH * HEIGHT);


function normalize(get, x0, y0, x1, y1) {
    const pixels = [];
    for (let y = 0; y < HEIGHT; ++y) {
        const sy = y0 + (y + 0.5) * (y1 - y0) / HEIGHT - 0.5;
        for (let x = 0; x < WIDTH; ++x) {
            const sx = x0 + (x + 0.5) * (x1 - x0) / WIDTH - 0.5;
            const xi = Math.floor(sx), yi = Math.floor(sy), fx = sx - xi, fy = sy - yi;
            pixels.push((1 - fy) * ((1 - fx) * get(xi, yi) + fx * get(xi + 1, yi)) +
                fy * ((1 - fx) * get(xi, yi + 1) + fx * get(xi + 1, yi + 1)));
        }
    }
    return pixels;
}

function model(fonts) {
    const templates = {};
    for (const font of fonts) {
        for (const size of font.sizes) {
            const alpha = require('zlib').inflateSync(Buffer.from(size.alpha, 'base64'));
            for (const ch of new Set(GLYPHS)) {
                const g = size.glyphs[ch.charCodeAt(0)];
                if (!g || !g[2]) continue;
                for (const cutoff of [120, 185]) {
                    const get = (x, y) => x >= 0 && x < g[2] && y >= 0 && y < g[3] &&
                        alpha[(y + g[1]) * size.atlasW + x + g[0]] >= cutoff ? 1 : 0;
                    let l = g[2], t = g[3], r = 0, b = 0;
                    for (let y = 0; y < g[3]; y++) for (let x = 0; x < g[2]; x++) {
                        if (!get(x, y)) continue;
                        l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + 1); b = Math.max(b, y + 1);
                    }
                    if (l >= r || t >= b) continue;
                    (templates[ch] || (templates[ch] = [])).push({
                        pixels: normalize(get, l, t, r, b), aspect: (r - l) / (b - t),
                        height: (b - t) / size.size,
                    });
                }
            }
        }
    }
    return templates;
}

function line(frame, width, height, rect, threshold, dark = false) {
    const [left, top, right, bottom] = rect.map((n, i) => Math.round(n * (i % 2 ? height / 480 : width / 1280)));
    const regionWidth = right - left, regionHeight = bottom - top;
    if (!(regionWidth > 0 && regionHeight > 0)) return [];      // 0.7.1: an area that ends before it starts crashed the read
    const mask = new Uint8Array(regionWidth * regionHeight);
    const columns = new Uint8Array(regionWidth);
    for (let y = 0; y < regionHeight; y++) for (let x = 0; x < regionWidth; x++) {
        const i = ((top + y) * width + left + x) * 4;
        const low = Math.min(frame[i], frame[i + 1], frame[i + 2]);
        const high = Math.max(frame[i], frame[i + 1], frame[i + 2]);
        if (dark ? high < threshold : low >= threshold && high - low <= 50) {
            mask[y * regionWidth + x] = 1; columns[x]++;
        }
    }
    const get = (x, y) => x >= 0 && x < regionWidth && y >= 0 && y < regionHeight ? mask[y * regionWidth + x] : 0;
    const glyphs = [];
    for (let x = 0; x < regionWidth;) {
        if (!columns[x]) { x++; continue; }
        const start = x;
        while (x < regionWidth && columns[x]) x++;
        let y0 = regionHeight, y1 = 0;
        for (let i = start; i < x; i++) for (let y = 0; y < regionHeight; y++) if (get(i, y)) {
            y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
        }
        if (x - start >= 2 && y1 - y0 >= 2) {
            glyphs.push({ start, end: x, top: y0, height: y1 - y0, aspect: (x - start) / (y1 - y0),
                pixels: normalize(get, start, y0, x, y1) });
        }
    }
    return glyphs;
}

function score(glyph, ch, templates, capHeight) {
    const scores = glyph.scores || (glyph.scores = {});
    if (scores[ch] !== undefined) return scores[ch];
    let best = Infinity;
    for (const ref of templates[ch] || []) {
        const shape = glyph.pixels.reduce((n, v, i) => n + Math.abs(v - ref.pixels[i]), 0) / (WIDTH * HEIGHT);
        const ratio = Math.abs(Math.log(glyph.aspect / ref.aspect));
        const height = Math.abs(glyph.height / capHeight - ref.height / 0.71);
        best = Math.min(best, shape + 0.10 * ratio + 0.15 * height);
    }
    scores[ch] = best;
    return best;
}

function match(glyphs, pattern, templates, capHeight) {
    if (glyphs.length !== pattern.length) return null;
    let text = '', cost = 0;
    for (let i = 0; i < glyphs.length; i++) {
        if (pattern[i] === '?') { text += '?'; continue; }         // a letter the atlas does not have
        const glyph = glyphs[i], allowed = pattern[i] === '#' ? '0123456789' : pattern[i];
        const candidates = Array.from(allowed, (ch) => ({ ch, cost: score(glyph, ch, templates, capHeight) }))
            .sort((a, b) => a.cost - b.cost);
        const pick = candidates[0];
        if (pick.cost > 0.38 || (candidates.length > 1 && candidates[1].cost - pick.cost < 0.012)) return null;
        cost += pick.cost;
        text += pick.ch;
    }
    return { text, cost: cost / Math.max(1, pattern.replace(/\?/g, '').length) };
}

const TIMES = ['##:##', '#:##'];
// 0.6.1: Waze writes an hour and more as "1:24 hr"
const DURATIONS = ['#min', '##min', '###min', '#h', '##h', '#h#min', '#h##min', '##h##min', '#:##hr', '##:##hr'];
const DISTANCES = ['#', '##', '###', '####', '#.#', '##.#', '###.#', '#,##', '#,#', '##,#', '###,#'];

function candidates(glyphs, layout, templates) {
    if (!glyphs.length) return [];
    const capHeight = Math.max(...glyphs.map((g) => g.height));
    const tryPattern = (parts) => {
        const full = parts.join('');
        const reading = match(glyphs, full, templates, capHeight);
        if (!reading || reading.cost > 0.24) return;
        let offset = 0;
        const values = parts.map((p) => {
            const v = reading.text.slice(offset, offset + p.length); offset += p.length; return v;
        });
        out.push({ values, cost: reading.cost });
    };
    const out = [];
    if (layout === 'arrival') {
        TIMES.forEach((t) => tryPattern([t, 'arrival']));
    } else {
        for (const duration of DURATIONS) for (const distance of DISTANCES) for (const unit of ['km', 'mi', 'm']) {
            if (layout === 'trip') {
                tryPattern([duration, '·', distance, unit]);
                if (unit === 'm') tryPattern([duration, '·', distance, 'm', '????']);       // 0.7.0: "710 meter"
            }
            else for (const t of TIMES) tryPattern([t, 'ETA', duration, distance, unit]);
        }
    }
    return out.sort((a, b) => a.cost - b.cost);
}

/*
 * 0.8.0: Waze's day style (Nathan's screens, 7 Dec 2026): the arrival card, the split screen's arrival row and its turn
 * card are light with black text (the full-screen turn card stays black). A copy of the picture with those light areas
 * turned negative reads like the night style. null when none of them is light.
 */
const DAY_AREAS = [[150, 372, 520, 470], [284, 414, 760, 460], [826, 16, 1262, 200]];      // reference pixels, sampled
const DAY_INVERT = [[108, 366, 540, 478], [112, 406, 782, 468], [806, 8, 1272, 320]];
const days = new WeakMap();                     // a picture's copy is made once, for the arrival and the turn
function dayFrame(frame, width, height) {
    if (!days.has(frame)) days.set(frame, makeDayFrame(frame, width, height));
    return days.get(frame);
}
function makeDayFrame(frame, width, height) {
    const sx = width / 1280, sy = height / 480;
    const light = DAY_AREAS.map(([x0, y0, x1, y1]) => {
        let n = 0, bright = 0;
        for (let y = y0; y < y1; y += 5) for (let x = x0; x < x1; x += 7) {
            bright += +(frame[(Math.round(y * sy) * width + Math.round(x * sx)) * 4 + 1] > 160); n++;
        }
        return bright / n > 0.7;
    });
    if (!light.some(Boolean)) return null;
    const out = Buffer.from(frame), done = new Uint8Array(width * height);
    DAY_INVERT.forEach(([x0, y0, x1, y1], k) => {
        if (!light[k]) return;
        for (let y = Math.round(y0 * sy); y < Math.round(y1 * sy); y++) {
            for (let x = Math.round(x0 * sx); x < Math.min(width, Math.round(x1 * sx)); x++) {
                const p = y * width + x;
                if (done[p]) continue;
                done[p] = 1;
                const i = p * 4;
                out[i] = 255 - out[i]; out[i + 1] = 255 - out[i + 1]; out[i + 2] = 255 - out[i + 2];
            }
        }
    });
    out.day = true;
    return out;
}

function readEta(frame, width, height, templates) {
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return null;
    const night = readEtaAsIs(frame, width, height, templates);
    if (night || frame.day) return night;
    const day = dayFrame(frame, width, height);
    return day ? readEtaAsIs(day, width, height, templates) : null;
}

function readEtaAsIs(frame, width, height, templates) {
    const reads = [];
    for (const layout of Object.keys(AREAS)) for (const threshold of [187, 208, 166, 227]) {
        const lines = AREAS[layout].map((r) => line(frame, width, height, r, threshold));
        let arrival, duration, distance, unit, cost;
        if (layout === 'dashboard') {
            const row = candidates(lines[0], layout, templates)[0];
            if (!row) continue;
            [arrival, , duration, distance, unit] = row.values;
            cost = row.cost;
        } else {
            const time = candidates(lines[0], 'arrival', templates)[0];
            const trip = candidates(lines[1], 'trip', templates)[0];
            if (!time || !trip) continue;
            arrival = time.values[0];
            [duration, , distance, unit] = trip.values;
            cost = (time.cost + trip.cost) / 2;
        }
        const clock = arrival.split(':').map(Number);
        if (clock[0] > 23 || clock[1] > 59 || Number(distance.replace(',', '.')) <= 0) continue;
        reads.push({
            arrival: arrival.padStart(5, '0'),
            duration: duration.replace(/(\d)(h|min)/g, '$1 $2').replace(/h(?=\d)/g, 'h '),
            distance: distance + ' ' + unit, layout, cost,
        });
    }
    reads.sort((a, b) => a.cost - b.cost);
    return reads[0] || null;
}

// Full-screen Waze has a separate trip row. A failed arrival-clock OCR
// need not block the speed sign when that row still confirms metric units.
function readMetricTrip(frame, width, height, templates) {
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return false;
    let best = null;
    for (const threshold of [187, 208, 166, 227]) {
        const glyphs = line(frame, width, height, AREAS.fullscreen[1], threshold);
        const trip = candidates(glyphs, 'trip', templates)[0];
        if (trip && Number(trip.values[2].replace(',', '.')) > 0 && (!best || trip.cost < best.cost)) best = trip;
    }
    return !!best && /^(km|m)$/.test(best.values[3]);
}

const TURN_THRESHOLDS = [187, 208, 166, 227];

function readTurnDistance(frame, width, height, rect, threshold, templates) {
    const glyphs = line(frame, width, height, rect, threshold);
    if (!glyphs.length) return null;
    const cap = Math.max(...glyphs.map(g => g.height));
    for (const unit of ['km', 'mi', 'm']) for (const pattern of DISTANCES) {
        const result = match(glyphs, pattern + unit, templates, cap);
        if (!result || result.cost > 0.21) continue;
        const value = result.text.slice(0, -unit.length);
        // 0.5.2: "0 m" is a distance too (the turn is here): the card shows it at the moment of the manoeuvre
        if (Number(value.replace(',', '.')) >= 0) return value + ' ' + unit;
    }
    return null;
}

function wholeGlyph(frame, width, height, rect, threshold) {
    const [left, top, right, bottom] = rect.map((n, i) => Math.round(n * (i % 2 ? height / 480 : width / 1280)));
    const w = right - left, h = bottom - top, mask = new Uint8Array(w * h);
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = ((top + y) * width + left + x) * 4;
        const lo = Math.min(frame[i], frame[i + 1], frame[i + 2]), hi = Math.max(frame[i], frame[i + 1], frame[i + 2]);
        if (lo >= threshold && hi - lo <= 50) {
            mask[y * w + x] = 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
        }
    }
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const get = (x, y) => x >= 0 && x < w && y >= 0 && y < h ? mask[y * w + x] : 0;
    return { start: x0, end: x1, top: y0, height: y1 - y0, aspect: (x1 - x0) / (y1 - y0), pixels: normalize(get, x0, y0, x1, y1) };
}

// The dashboard's turn card moves up when Waze shows a "then" row: find its distance row.
function cardAreas(frame, width, height) {
    const sx = width / 1280, sy = height / 480;
    let top = -1;
    for (let y = 20; y < 160; y++) {
        let n = 0;
        for (let x = 892; x < 1080; x += 2) {
            const i = (Math.round(y * sy) * width + Math.round(x * sx)) * 4;
            if (Math.min(frame[i], frame[i + 1], frame[i + 2]) >= 187) n++;
        }
        if (n >= 2) { if (top < 0) top = y; continue; }
        if (top >= 0 && y - top >= 15) {
            const mid = (top + y) / 2;
            return [[826, mid - 28, 878, mid + 28], [892, top - 10, 1080, y + 10]];
        }
        top = -1;
    }
    return null;
}

function roundabout(frame, width, height, rect, templates) {
    for (const threshold of [135, 105, 165]) {
        const icons = line(frame, width, height, rect, threshold);
        if (!icons.length || icons.length > 3) continue;
        const icon = icons.length === 1 ? icons[0] : wholeGlyph(frame, width, height, rect, threshold);
        if (!icon) continue;
        const span = icon.end - icon.start;
        if (icon.height < height * 0.055 || icon.aspect < 0.78 || icon.aspect > 1.24) continue;
        const radial = (angle, radius) => {
            const x = Math.floor(WIDTH * (0.5 + radius * Math.cos(angle)));
            const y = Math.floor(HEIGHT * (0.5 + radius * Math.sin(angle)));
            return icon.pixels[y * WIDTH + x];
        };
        let rim = 0, corners = 0;
        for (let i = 0; i < 24; i++) {
            const angle = i * Math.PI / 12;
            if (Math.max(radial(angle, 0.40), radial(angle, 0.46)) >= 0.5) rim++;
            if (i % 6 === 3 && radial(angle, 0.61) >= 0.5) corners++;
        }
        if (rim < (icons.length === 1 ? 19 : 10) || corners > 1) continue;
        const digitRect = [
            rect[0] + (icon.start + span * 0.26) * 1280 / width,
            rect[1] + (icon.top + icon.height * 0.20) * 480 / height,
            rect[0] + (icon.end - span * 0.26) * 1280 / width,
            rect[1] + (icon.top + icon.height * 0.80) * 480 / height,
        ];
        const readings = new Set();
        for (const level of [187, 208, 166]) {
            const digits = line(frame, width, height, digitRect, level);
            if (digits.length !== 1 || digits[0].height < icon.height * 0.28 || digits[0].height > icon.height * 0.57) continue;
            const result = match(digits, '#', templates, digits[0].height);
            if (result && result.cost <= 0.22) readings.add(Number(result.text));
        }
        if (readings.size === 1) return [...readings][0];
        if (icons.length !== 1) continue;
        return 0;
    }
    return null;
}

function readFork(frame, width, height, rect) {
    const route = line(frame, width, height, rect, 176), both = line(frame, width, height, rect, 75);
    if (route.length !== 1 || both.length !== 1 || route[0].height < height * 0.055 ||
        both[0].aspect < 0.48 || both[0].aspect > 1 || both[0].height < route[0].height) return null;
    const ranks = Object.keys(FORKS).map(kind => {
        const [primary, branches] = FORKS[kind];
        return { kind, route: shapeCost(route[0], primary), both: shapeCost(both[0], branches) };
    }).sort((a, b) => a.route + a.both - b.route - b.both);
    return ranks[0].route <= 0.14 && ranks[0].both <= 0.15 &&
        ranks[1].route + ranks[1].both - ranks[0].route - ranks[0].both >= 0.20 ? ranks[0].kind : null;
}

/*
 * 0.7.0: lanes and the "then" arrow on this iPhone's fullscreen turn card (Nathan's screens, 6 Dec 2026). The card is
 * black from the top; the distance, a road row, the lane row (arrows with small ticks between them, the lane to take
 * white, the others grey) and, under a thin line, an optional "then" row with the next arrow right (or left) in it.
 * Arrows are told apart by where their top sits against their foot, so no templates are needed.
 * 0.7.1: the split-screen card too (frames of 1 Dec 2026): its lane row and "then" row are a lighter band at the
 * card's foot (brownish, so ink needs to be brighter there), the "then" arrow at the right.
 */
// where lanes are looked for, per layout (reference pixels), and how bright ink must be
const LANE_AREA = { fullscreen: [122, 530, 96, 260, 75], dashboard: [805, 1265, 96, 300, 118] };
function cardBlocks(frame, width, height, minimum, x0, x1, y0, y1) {
    const sx = width / 1280, sy = height / 480;
    const ink = (x, y) => {
        const i = (y * width + x) * 4;
        const lo = Math.min(frame[i], frame[i + 1], frame[i + 2]), hi = Math.max(frame[i], frame[i + 1], frame[i + 2]);
        return lo >= minimum && hi - lo <= 48;
    };
    return { ink, left: Math.round(x0 * sx), right: Math.round(x1 * sx), top: Math.round(y0 * sy), bottom: Math.round(y1 * sy) };
}

/** Runs of rows with ink in an area: [{ y0, y1 }]. */
function rowsOf(a) {
    const out = [];
    let start = -1;
    for (let y = a.top; y <= a.bottom; y++) {
        let n = 0;
        if (y < a.bottom) for (let x = a.left; x < a.right; x++) n += +a.ink(x, y);
        if (n >= 2) { if (start < 0) start = y; } else if (start >= 0) { out.push({ y0: start, y1: y }); start = -1; }
    }
    return out;
}

/** Glyph boxes of a row: columns with ink, with their own top and bottom. */
function boxesOf(a, row) {
    const out = [];
    let start = -1;
    for (let x = a.left; x <= a.right; x++) {
        let any = false;
        if (x < a.right) for (let y = row.y0; y < row.y1; y++) if (a.ink(x, y)) { any = true; break; }
        if (any) { if (start < 0) start = x; continue; }
        if (start < 0) continue;
        let top = row.y1, bottom = row.y0;
        for (let y = row.y0; y < row.y1; y++) for (let i = start; i < x; i++) if (a.ink(i, y)) { top = Math.min(top, y); bottom = Math.max(bottom, y + 1); break; }
        out.push({ x0: start, x1: x, y0: top, y1: bottom });
        start = -1;
    }
    return out;
}

/** 'left' | 'right' | 'straight' for an arrow glyph, and how bright it is. */
function arrowOf(frame, width, a, g) {
    const centre = (y0, y1) => {
        let sum = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = g.x0; x < g.x1; x++) if (a.ink(x, y)) { sum += x; n++; }
        return n ? sum / n : null;
    };
    const h = g.y1 - g.y0, w = g.x1 - g.x0;
    const head = centre(g.y0, g.y0 + Math.round(h * 0.45)), foot = centre(g.y0 + Math.round(h * 0.7), g.y1);
    if (head === null || foot === null) return null;
    const lean = (head - foot) / w;
    // 0.8.0: one arrow that goes straight on and branches off: the topmost head stands over the foot while the glyph
    // reaches much further to one side
    const top = centre(g.y0, g.y0 + Math.max(2, Math.round(h * 0.22)));
    const toRight = g.x1 - foot, toLeft = foot - g.x0;
    if (top !== null && Math.abs(top - foot) / w < 0.17 && Math.max(toRight, toLeft) > 1.7 * Math.min(toRight, toLeft)) {
        const dir = toRight > toLeft ? 'right' : 'left';
        // which part is lit: the straight one (over the foot) or the branch (the far side)
        const reach = Math.min(toRight, toLeft);
        let stemSum = 0, stemN = 0, sideSum = 0, sideN = 0;
        for (let y = g.y0; y < g.y1; y++) for (let x = g.x0; x < g.x1; x++) {
            if (!a.ink(x, y)) continue;
            const v = frame[(y * width + x) * 4 + 1];
            if (y < g.y0 + h * 0.22) { stemSum += v; stemN++; }
            else if (dir === 'right' ? x > foot + reach + 1 : x < foot - reach - 1) { sideSum += v; sideN++; }
        }
        const stem = stemN ? stemSum / stemN : 0, side = sideN ? sideSum / sideN : 0;
        return { kind: 'straight-' + dir, bright: Math.max(stem, side), stem, side };
    }
    let sum = 0, n = 0;
    for (let y = g.y0; y < g.y1; y++) for (let x = g.x0; x < g.x1; x++) if (a.ink(x, y)) { sum += frame[(y * width + x) * 4 + 1]; n++; }
    return { kind: lean > 0.16 ? 'right' : lean < -0.16 ? 'left' : 'straight', bright: n ? sum / n : 0 };
}

/** The lane row of the card, [{ kind, active, branch: false }], or null. */
function readLanes(frame, width, height, layout) {
    const area = LANE_AREA[layout];
    if (!area) return null;
    const sy = height / 480, sx = width / 1280;
    // turned negative, the day style's faint lanes are darker than the night's
    const day = frame.day && layout === 'dashboard';           // there the card's own edge must stay outside the area
    const a = cardBlocks(frame, width, height, day ? 70 : area[4], day ? 815 : area[0], day ? 1255 : area[1], area[2], area[3]);
    for (const row of rowsOf(a)) {
        const h = (row.y1 - row.y0) / sy;
        if (h < 22 || h > 44) continue;
        const boxes = boxesOf(a, row);
        const arrows = boxes.filter(g => g.y1 - g.y0 >= (row.y1 - row.y0) * 0.75 && g.x1 - g.x0 <= 34 * sx && g.x1 - g.x0 >= 7 * sx);
        const ticks = boxes.filter(g => g.y1 - g.y0 < (row.y1 - row.y0) * 0.6 && g.x1 - g.x0 < 6 * sx);
        // a lane row: 2 to 6 arrows, nothing else wide in it, a tick between neighbours
        if (arrows.length < 2 || arrows.length > 6 || arrows.length + ticks.length !== boxes.length) continue;
        const between = arrows.slice(1).every((g, i) => ticks.some(t => t.x0 >= arrows[i].x1 && t.x1 <= g.x0) || g.x0 - arrows[i].x1 >= 28 * sx);
        if (!between) continue;
        const lanes = arrows.map(g => arrowOf(frame, width, a, g));
        if (lanes.some(l => !l)) continue;
        const brightest = Math.max(...lanes.map(l => l.bright));
        if (brightest < 200) continue;                         // no lane marked: not trusted
        const lit = (v) => v >= brightest - 40;
        return lanes.map(l => (l.kind.startsWith('straight-') ? { kind: l.kind, active: lit(l.stem), branch: lit(l.side) }
            : { kind: l.kind, active: lit(l.bright), branch: false }));
    }
    return null;
}

/** The arrow of the "then" row under the card's thin line: 'left' | 'right' | 'straight', or null. */
function readThen(frame, width, height, layout) {
    const sx = width / 1280, sy = height / 480;
    const arrowAt = (x0, x1, y0, y1) => {
        const a = cardBlocks(frame, width, height, 190, x0, x1, y0, y1);
        for (const row of rowsOf(a)) {
            const boxes = boxesOf(a, row);
            if (boxes.length !== 1) continue;
            const g = boxes[0], w = (g.x1 - g.x0) / sx, h = (g.y1 - g.y0) / sy;
            if (w < 8 || w > 36 || h < 18 || h > 38) continue;
            const read = arrowOf(frame, width, a, g);
            if (read) return { kind: read.kind, row: { y0: g.y0, y1: g.y1 } };
        }
        return null;
    };
    if (layout === 'dashboard') {
        // the word "then" at the left of the same row, the arrow at the right
        const found = arrowAt(1188, 1266, 150, 300);
        if (!found) return null;
        const word = cardBlocks(frame, width, height, 190, 815, 900, 0, 0);
        word.top = found.row.y0; word.bottom = found.row.y1;
        const letters = boxesOf(word, found.row);
        if (letters.length < 2) return null;
        const span = (letters[letters.length - 1].x1 - letters[0].x0) / sx, tall = Math.max(...letters.map(l => l.y1 - l.y0)) / sy;
        return span >= 18 && span <= 60 && tall <= 22 ? found.kind : null;
    }
    if (layout !== 'fullscreen') return null;
    // the line: a grey row across the card
    const grey = (y) => [180, 260, 340, 420, 500].every(x => {
        const i = (Math.round(y * sy) * width + Math.round(x * sx)) * 4, v = frame[i + 1];
        return v >= 35 && v <= 110 && Math.abs(frame[i] - v) <= 20;
    });
    let line0 = -1;
    for (let y = 180; y < 250; y += 0.67) if (grey(y)) { line0 = y; break; }
    if (line0 < 0) return null;
    const arrowIn = (x0, x1) => {
        const a = cardBlocks(frame, width, height, 170, x0, x1, line0 + 5, line0 + 42);
        const rows = rowsOf(a);
        if (!rows.length) return null;
        const boxes = boxesOf(a, { y0: rows[0].y0, y1: rows[rows.length - 1].y1 });
        if (boxes.length !== 1) return null;
        const g = boxes[0], w = (g.x1 - g.x0) / sx, h = (g.y1 - g.y0) / sy;
        if (w < 8 || w > 30 || h < 16 || h > 36) return null;
        const read = arrowOf(frame, width, a, g);
        return read && read.kind;
    };
    return arrowIn(478, 530) || arrowIn(122, 160);
}

// 0.5.2: while Waze shows its top buttons (bookmark, search, Stop) the fullscreen card sits about 130 px lower (its top
// edge at 145 instead of 15). The shift, in reference pixels: the card's black top edge found on three columns.
function cardShift(frame, width, height) {
    const dark = (x, y) => {
        const i = (y * width + x) * 4;
        return Math.max(frame[i], frame[i + 1], frame[i + 2]) < 24;
    };
    const xs = [640, 700, 760].map(x => Math.round(x * width / 1920));
    let top = -1, run = 0;
    for (let y = 0; y < Math.round(height * 0.58); y++) {
        if (xs.every(x => dark(x, y))) { if (!run) top = y; if (++run >= Math.round(height * 0.055)) break; }
        else { run = 0; top = -1; }
    }
    if (run < Math.round(height * 0.055)) return 0;
    const shift = (top - Math.round(height * 15 / 720)) * 480 / height;
    return shift > 60 && shift < 140 ? shift : 0;
}

// 0.5.3: where the card's icon and distance are (reference pixels), for readTurn and for the crops of what is unreadable
function turnAreas(frame, width, height, layout) {
    let areas = (layout === 'dashboard' && cardAreas(frame, width, height)) || TURNS[layout];
    if (!areas) return null;
    if (layout === 'dashboard') {
        // 0.5.2: a card with a lane row or "Go straight on" centres its first row: no icon where the others have it.
        // Then the icon is the first tall glyph of the row, and the distance follows it.
        const there = line(frame, width, height, areas[0], 187);
        if (!there.length && cardAreas(frame, width, height)) {
            const row = [830, areas[0][1], 1110, areas[0][3]], found = line(frame, width, height, row, 187);
            const icon = found.find(g => g.height >= height * 0.055 && g.aspect < 1.3);
            if (icon) {
                const x = (px) => row[0] + px * (row[2] - row[0]) / ((row[2] - row[0]) * width / 1280);
                const left = x(icon.start) - 2, right = x(icon.end) + 1;
                areas = [[left, areas[0][1], right, areas[0][3]], [right + 1, areas[1][1], 1110, areas[1][3]]];
            }
        }
    }
    if (layout === 'fullscreen') {
        const shift = cardShift(frame, width, height);
        if (shift) areas = areas.map(a => [a[0], a[1] + shift, a[2], a[3] + shift]);
        // 0.5.5: without a street name Waze moves the first row to the right. An arrow that sticks out of its area
        // gave its stem to the distance, read as a "1" in front ("120 m" became "1120 m"): find the icon in the row.
        const row = [areas[0][0], areas[0][1], 360, areas[0][3]];
        const found = line(frame, width, height, row, 187);
        const icon = found.find(g => g.height >= height * 0.055 && g.aspect < 1.3);
        if (icon && found.indexOf(icon) === 0) {
            const x = (px) => row[0] + px * 1280 / width;
            const left = x(icon.start) - 2, right = x(icon.end) + 1;
            // 0.5.7: only an icon that starts inside the icon's own area: a faint icon (a gradient roundabout ring)
            // is not found at 187, and then the first glyph is the distance's first digit, which must stay in the distance
            if (left < areas[0][2] && right > areas[0][2] + 1) areas = [[left, areas[0][1], right, areas[0][3]], [right + 1, areas[1][1], 360 + right - areas[0][2], areas[1][3]]];
        }
    }
    return areas;
}

function readTurn(frame, width, height, templates, layout) {
    if (frame.length !== width * height * 4) return null;
    if (!frame.day && layout === 'dashboard') {                       // 0.8.0: the split screen's card in the day style
        const day = dayFrame(frame, width, height);
        if (day) frame = day;
    }
    const areas = turnAreas(frame, width, height, layout);
    if (!areas) return null;
    const exit = roundabout(frame, width, height, areas[0], templates);
    if (exit === 0) return null;
    // 0.8.0: the split card with a road name under the distance centres its icon on both rows, so lower
    const icons = layout === 'dashboard' ? [areas[0], [areas[0][0], areas[0][1] + 32, areas[0][2], areas[0][3] + 32]] : [areas[0]];
    let fork = null;
    if (exit === null) for (const rect of icons) { fork = fork || readFork(frame, width, height, rect); }
    const lanes = exit === null ? readLanes(frame, width, height, layout) : null;
    const then = readThen(frame, width, height, layout);
    for (const threshold of TURN_THRESHOLDS) {
        let kind = fork || 'roundabout';
        if (exit === null && !fork) {
            let known = null;
            for (const rect of icons) {
                const arrow = line(frame, width, height, rect, threshold);
                const glyph = arrow[0];
                const valid = arrow.length === 1 && glyph.height >= height * 0.055 && glyph.aspect >= 0.3 && glyph.aspect <= 1.1;
                const ranks = valid ? Object.keys(ARROWS).map(kind => ({ kind, cost: arrowCost(glyph, ARROWS[kind]) }))
                    .sort((a, b) => a.cost - b.cost) : null;
                if (ranks && ranks[0].cost <= 0.15 && ranks[1].cost - ranks[0].cost >= 0.13) { known = ranks[0].kind; break; }
            }
            if (known) kind = known;
            else if (lanes) kind = 'lanes';
            else kind = 'other';        // 0.5.0: an icon not known: the distance is still worth showing
        }
        // the digits start right where the icon's area ends (0.5.0: they used to start up to 15 px later, which cut
        // the first digit of a text that begins early after a narrow arrow)
        const distance = readTurnDistance(frame, width, height, [areas[0][2] + 1, areas[1][1], areas[1][2], areas[1][3]], threshold, templates);
        if (distance) {
            const turn = { kind, distance };
            if (exit !== null) turn.exit = exit;
            if (lanes) turn.lanes = lanes;
            if (then) turn.then = then;
            return turn;
        }
    }
    return null;
}

// 0.5.2: a Waze alert card (speed camera, average speed check, ...) sits over the arrival card in the fullscreen
// layout: its title, "In 240 m", and an orange button (Close; or Still there / Not there once it is passed). The
// kind is told by the icon top right (a speed camera is orange and cream), the distance read after "In".
const ORANGE = (f, i) => f[i] > 230 && f[i + 1] > 110 && f[i + 1] < 175 && f[i + 2] < 70;
function readAlert(frame, width, height, templates) {
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return null;
    const sx = width / 1920, sy = height / 720;
    // the orange button: a run of orange rows down the card's middle, in the lower half
    const x = Math.round(400 * sx);
    let top = -1, run = 0;
    for (let y = Math.round(430 * sy); y < height; y++) {
        if (ORANGE(frame, (y * width + x) * 4)) { if (!run) top = y; run++; } else if (run < 30) { run = 0; top = -1; } else break;
    }
    if (run < 30 * sy) return null;
    // the distance row above it: "In 240 m", its text 28 to 62 px above the button
    const rect = [198 * sx * 1280 / width, (top - 62 * sy) * 480 / height, 430 * sx * 1280 / width, (top - 28 * sy) * 480 / height];
    let distance = null;
    for (const threshold of [160, 185, 140, 205]) {
        const glyphs = line(frame, width, height, rect, threshold);
        if (glyphs.length < 4) continue;
        const cap = Math.max(...glyphs.map(g => g.height));
        for (const unit of ['km', 'm']) for (const pattern of DISTANCES) {
            const result = match(glyphs, 'ln' + pattern + unit, templates, cap);
            if (!result || result.cost > 0.24) continue;
            const value = result.text.slice(2, -unit.length);
            if (Number(value.replace(',', '.')) >= 0) { distance = value + ' ' + unit; break; }
        }
        if (distance) break;
    }
    if (!distance) return null;
    // the icon: orange pixels to the right of the text, above the button
    let icon = 0;
    for (let y = Math.round((top - 190 * sy)); y < top - 24 * sy; y += 2) {
        for (let xx = Math.round(640 * sx); xx < Math.round(800 * sx); xx += 2) {
            const i = (y * width + xx) * 4;
            icon += +(frame[i] > 200 && frame[i + 1] > 90 && frame[i + 1] < 190 && frame[i + 2] < 90);
        }
    }
    return { kind: icon >= 20 ? 'camera' : 'alert', distance };
}

// 0.5.3: what is on screen but could not be read, as pixel rects { kind, x, y, w, h } the reader keeps small crops of,
// to learn from at the next drive instead of driving every road: a sign (its digits not known), an alert card
// (no distance), a turn icon it only calls 'other'. found: { wantsLimit, limit, wantsAlert, alert, turn }.
function unreadable(frame, width, height, layout, found) {
    const out = [], sx = width / 1280, sy = height / 480;
    const rect = (kind, x, y, w, h) => {
        const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
        out.push({ kind, x: x0, y: y0, w: Math.min(width - x0, Math.round(w)), h: Math.min(height - y0, Math.round(h)) });
    };
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return out;
    if (found.wantsLimit && !found.limit && layout) {
        const ring = signRing(frame, width, height, layout);
        if (ring) rect('sign', (ring.x - ring.radius - 10) * sx, (ring.y - ring.radius - 10) * sy, (ring.radius + 10) * 2 * sx, (ring.radius + 10) * 2 * sy);
    }
    if (found.wantsAlert && !found.alert) {
        const x = Math.round(400 * width / 1920);
        let top = -1, run = 0;
        for (let y = Math.round(430 * height / 720); y < height; y++) {
            if (ORANGE(frame, (y * width + x) * 4)) { if (!run) top = y; run++; } else if (run < 30) { run = 0; top = -1; } else break;
        }
        if (run >= 30 * height / 720) rect('alert', 150 * width / 1920, top - 190 * height / 720, 670 * width / 1920, 180 * height / 720);
    }
    if (found.turn && found.turn.kind === 'other' && layout) {
        const areas = turnAreas(frame, width, height, layout);
        if (areas) rect('icon', areas[0][0] * sx, Math.min(areas[0][1], areas[1][1]) * sy, (areas[1][2] - areas[0][0]) * sx,
            (Math.max(areas[0][3], areas[1][3]) - Math.min(areas[0][1], areas[1][1])) * sy);
    }
    return out;
}

const WAZE_DOCK = [
    '000001110000','000100000100','001011111010','000111111100','000111111101','011110110110','011110110110','001111111110',
    '001110110110','101110010110','011111001101','101111111100','010001111000','000000000000','001001100100','000110011000',
].join('');

// the same icon as this car's iPhone draws it (frames in test/waze-eta-reader); its dock rows are 73 apart
const WAZE_DOCK_CAR = [
    '000001111000', '000111111100', '001111111110', '001111111110', '001111111110', '011100111011', '011110111011', '011111111111',
    '011111111111', '011110111011', '011110110111', '111111000110', '111111111110', '011111111110', '000001111100', '000001110000',
].join('');

// 0.8.0: in the day style the dock is light and the icon's shape is not found: its light-blue tile with the white
// ghost and its black lines says Waze just as well
function hasWazeTile(frame, width, height) {
    const sx = width / 1920, sy = height / 720;
    const cyan = (i) => frame[i] < 90 && frame[i + 1] > 170 && frame[i + 1] < 235 && frame[i + 2] > 230;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    for (let y = 0; y < height; y += 2) for (let x = 0; x < Math.round(140 * sx); x += 2) {
        if (!cyan((y * width + x) * 4)) continue;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const w = (x1 - x0) / sx, h = (y1 - y0) / sy;
    if (!(w >= 70 && w <= 100 && h >= 70 && h <= 100)) return false;
    let n = 0, blue = 0, white = 0, black = 0;
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) {
        const i = (y * width + x) * 4;
        n++;
        if (cyan(i)) blue++;
        else if (Math.min(frame[i], frame[i + 1], frame[i + 2]) > 225) white++;
        else if (Math.max(frame[i], frame[i + 1], frame[i + 2]) < 60) black++;
    }
    return blue / n > 0.35 && white / n > 0.15 && black / n > 0.03;
}

function hasWazeDock(frame, width, height) {
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return false;
    return hasWazeTile(frame, width, height) || [0, 61, 73, 122, 146].some(offset => {
        const glyphs = line(frame, width, height, [22, 149 + offset, 67, 205 + offset], 172);
        return glyphs.length === 1 && glyphs[0].height >= height * 0.050 && glyphs[0].height <= height * 0.077 &&
            glyphs[0].aspect >= 0.83 && glyphs[0].aspect <= 1.16 &&
            Math.min(shapeCost(glyphs[0], WAZE_DOCK), shapeCost(glyphs[0], WAZE_DOCK_CAR)) <= 0.16;
    });
}

// 0.5.0: Waze draws the sign's digits in a narrow face of its own: the atlas' 9 matched them poorly (cost 0.30, over
// the limit: every 90 sign was missed), so the sign's 9 is learned from this car's iPhone (sign-glyphs.json, made
// from frames of 1 Dec 2026) and tried as well. Only the sign reads with them.
let signTemplates = null;
function signModel(templates) {
    if (signTemplates && signTemplates.base === templates) return signTemplates.model;
    const extra = require('./sign-glyphs.json'), model = Object.assign({}, templates);
    Object.keys(extra).forEach((ch) => { model[ch] = (templates[ch] || []).concat(extra[ch]); });
    signTemplates = { base: templates, model };
    return model;
}

// Calibrated for the metric 8:3 CarPlay layouts. The coloured rim and light disc
// disambiguate the sign from the actual speed in the adjacent dark dial.
// This car's iPhone (frames in test/waze-eta-reader): the sign's rim is purple-blue, about 115,115,254; the upstream
// frames' rim is red. Either is a rim.
// the sign's ring (reference pixels: its centre and radius), or null
function signRing(frame, width, height, layout) {
    if (frame.length !== width * height * 4 || Math.abs(width / height - 8 / 3) > 0.03) return null;
    const origin = { dashboard: [695, 59], fullscreen: [1185, 52] }[layout];
    if (!origin) return null;
    const sx = width / 1280, sy = height / 480;
    const pixel = (x, y) => (Math.round(y * sy) * width + Math.round(x * sx)) * 4;
    const red = (i) => frame[i] >= 165 && frame[i] - frame[i + 1] >= 42 && frame[i] - frame[i + 2] >= 35;
    const purple = (i) => frame[i + 2] >= 190 && frame[i + 2] - frame[i] >= 70 && frame[i + 2] - frame[i + 1] >= 70;
    const white = (i) => Math.min(frame[i], frame[i + 1], frame[i + 2]) >= 170;
    const rings = [];
    // 0.5.0: the sign sits lower while Waze shows its top buttons (search, Stop): look 95 px (reference) further down
    for (let dy = -7; dy <= 95; dy++) for (let dx = -7; dx <= 7; dx++) {
        const x = origin[0] + dx, y = origin[1] + dy;
        // 0.5.2: the sign grows (radius up to 32) while the car is over the limit
        for (const radius of [14, 16, 18, 20, 22, 26, 30]) {
            let rim = 0, disc = 0;
            for (let a = 0; a < 16; a++) {
                const angle = a * Math.PI / 8, u = Math.cos(angle) * radius, v = Math.sin(angle) * radius;
                rim += +(red(pixel(x + u, y + v)) || purple(pixel(x + u, y + v)));
                disc += +white(pixel(x + u * 0.66, y + v * 0.66));
            }
            if (rim >= 13 && disc >= 12) rings.push({ x, y, radius, rank: rim * 3 + disc - Math.hypot(dx, dy) * 0.35 });
        }
    }
    rings.sort((a, b) => b.rank - a.rank);
    return rings.length ? rings[0] : null;
}

function readSpeedLimit(frame, width, height, templates, layout) {
    const ring = signRing(frame, width, height, layout);
    if (!ring) return null;
    const { x, y, radius } = ring, sy = height / 480;
    const rect = [x - radius * 0.68, y - radius * 0.58, x + radius * 0.68, y + radius * 0.64];
    const counts = new Map();
    for (const cutoff of [80, 110, 125, 140]) {
        const digits = line(frame, width, height, rect, cutoff, true);
        if (digits.length < 2 || digits.length > 3) continue;
        const cap = Math.max(...digits.map(g => g.height));
        if (cap < radius * sy * 0.55 || digits.some(g => g.height < cap * 0.78)) continue;
        const value = match(digits, '#'.repeat(digits.length), signModel(templates), cap);
        if (!value || value.cost > 0.265 || value.text[0] === '0') continue;
        const kmh = Number(value.text);
        if (kmh < 10 || kmh > 130 || kmh % 5 !== 0) continue;
        counts.set(kmh, (counts.get(kmh) || 0) + 1);
    }
    return counts.size === 1 && [...counts.values()][0] >= 2 ? [...counts.keys()][0] : null;
}

module.exports = { model, readEta, readMetricTrip, readTurn, readSpeedLimit, readAlert, unreadable, hasWazeDock };
