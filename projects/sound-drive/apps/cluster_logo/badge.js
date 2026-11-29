'use strict';

const { Canvas, ramp } = require('./kit/canvas');

// Each path is an original outline in an 82-unit cap-height grid.
// Additional contours cut the open counters out of digits and letters.
const GLYPHS = {
    M: [146, '0,82 51,0 88,0 88,32 111,0 146,0 146,82 112,82 112,42 88,82 56,82 56,42 31,82'],
    X: [155, '29,0 70,0 88,19 115,0 155,0 108,38 136,82 95,82 78,55 44,82 0,82 57,38'],
    Z: [115, '7,0 115,0 115,19 47,61 114,61 114,82 0,82 0,62 68,21 7,21'],
    L: [100, '0,0 34,0 34,60 100,60 100,82 0,82'],
    i: [34, '0,0 34,0 34,19 0,19', '0,29 34,29 34,82 0,82'],
    e: [98, '0,20 7,15 30,12 68,12 91,15 98,20 98,54 28,54 28,65 98,65 98,82 29,82 7,78 0,73', '27,28 72,28 72,40 27,40'],
    d: [103, '70,0 103,0 103,82 29,82 8,78 0,71 0,29 8,22 30,19 70,19', '32,38 70,38 70,63 32,63'],
    0: [114, '0,7 8,3 31,0 82,0 105,3 114,7 114,75 105,79 82,82 31,82 8,79 0,75', '36,21 56,19 77,21 77,61 56,63 36,61'],
    1: [66, '0,9 30,0 66,0 66,82 31,82 31,24 0,31'],
    2: [115, '7,0 101,0 115,6 115,34 103,43 37,60 115,60 115,82 0,82 0,52 13,44 80,25 80,20 0,20'],
    3: [134, '26,4 54,0 108,0 128,3 134,8 122,33 111,39 122,44 110,70 100,78 76,82 0,79 10,59 72,63 81,60 87,48 42,48 50,32 91,32 97,20 20,22'],
    4: [113, '57,0 99,0 45,44 78,44 78,29 113,29 113,82 78,82 78,65 0,65 0,42'],
    5: [114, '8,0 114,0 114,20 41,20 37,34 97,34 114,43 114,71 98,82 0,82 0,62 77,62 77,50 0,50'],
    6: [114, '16,0 110,0 110,20 40,20 34,25 34,34 94,34 114,43 114,73 97,82 20,82 0,74 0,13', '34,51 80,51 80,64 34,64'],
    7: [109, '0,0 109,0 109,18 64,82 25,82 69,21 0,21'],
    8: [115, '16,0 99,0 114,8 114,32 105,39 115,46 115,73 99,82 16,82 0,73 0,46 10,39 1,32 1,8', '33,17 81,17 81,30 33,30', '32,49 83,49 83,64 32,64'],
    9: [114, '17,0 94,0 114,9 114,69 99,82 4,82 4,62 72,62 80,57 80,49 17,49 0,40 0,9', '34,17 80,17 80,32 34,32'],
};
const STRIPES = [
    [0, '#35bade', '#50cdea', '#0b8dcc'],
    [37, '#0854ad', '#227ace', '#052e73'],
    [74, '#dd3336', '#ed5354', '#9f0618'],
];
const SILVER = ['#aeb3bf', '#b9bec7', '#d1d4da', '#eceef1', '#b7bbc5', '#a2a7b2', '#a6abb5'];
const HEIGHT = 88;
const MAX_SCALE = 2;
const MAX_TEXTURE_WIDTH = 1920;
const TITLE = { font: 'bold', literal: true };
const measure = new Canvas(1, 1);

function plan(label) {
    const match = /^((?:(?:i?X[1-7]?|i[3457]|Z[34]) )?X?M[0-9]*[ideL]*)(?: (.+))?$/.exec(label);
    if (!match) throw new Error('Unknown emblem ' + label);
    const [, main, suffix] = match;
    const shapes = [];
    let x = 3;
    for (const char of main) {
        if (char === ' ') { x += 14; continue; }
        if (char === 'M') {
            for (const [offset, ...colors] of STRIPES) {
                shapes.push({ x: x + offset, colors, paths: ['0,82 51,0 88,0 37,82'] });
            }
            x += 111;
        }
        const [width, ...paths] = GLYPHS[char];
        shapes.push({ x, paths, colors: SILVER });
        x += width + 13;
    }
    const suffixX = x + 6;
    const width = Math.ceil(suffix ? suffixX + measure.textWidth(suffix.toUpperCase(), 35, TITLE) + 6 : x - 10);
    const scale = Math.min(MAX_SCALE, MAX_TEXTURE_WIDTH / width);
    return { width, height: HEIGHT, iw: Math.ceil(width * scale), ih: Math.ceil(HEIGHT * scale),
        scale, shapes, suffix, suffixX };
}

function paintShape(pixels, width, shape, scale) {
    const paths = shape.paths.map(path => path.split(' ').map(pair => pair.split(',').map(Number)));
    for (let row = 0; row < Math.floor(82 * scale); row++) {
        const py = (row + 0.5) / scale;
        const edges = [];
        for (const points of paths) {
            for (let index = 0; index < points.length; index++) {
                const [x1, y1] = points[index], [x2, y2] = points[(index + 1) % points.length];
                if ((y1 > py) !== (y2 > py)) edges.push((shape.x + x1 + (py - y1) * (x2 - x1) / (y2 - y1)) * scale);
            }
        }
        edges.sort((a, b) => a - b);
        const color = ramp(shape.colors, py / 82);
        for (let index = 0; index < edges.length; index += 2) {
            const left = edges[index], right = edges[index + 1];
            for (let column = Math.floor(left); column < Math.ceil(right); column++) {
                const coverage = Math.min(column + 1, right) - Math.max(column, left);
                const dest = ((row + Math.round(3 * scale)) * width + column) * 4;
                const existing = pixels[dest + 3] / 255;
                const alpha = Math.min(1, existing + coverage);
                for (let channel = 0; channel < 3; channel++) {
                    pixels[dest + channel] = Math.round((pixels[dest + channel] * existing + color[channel] * coverage) / (existing + coverage));
                }
                pixels[dest + 3] = Math.round(255 * alpha);
            }
        }
    }
}

function draw(art) {
    const canvas = new Canvas(art.iw, art.ih);
    for (const shape of art.shapes) paintShape(canvas.d, canvas.w, shape, art.scale);
    if (art.suffix) canvas.text(art.suffix.toUpperCase(), art.suffixX * art.scale, 63 * art.scale, 35 * art.scale, '#c9ccd4', TITLE);
    return canvas;
}

module.exports = { plan, draw };
