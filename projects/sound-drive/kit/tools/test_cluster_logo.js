'use strict';

// Test the new overlay against a renderer and SOME/IP stand-in.
const assert = require('assert');
const EventEmitter = require('events');
const Module = require('module');
const path = require('path');
const appDir = path.resolve(__dirname, '../../apps/cluster_logo');
const runtimeDir = path.resolve(__dirname, '../runtime');
const spec = require(path.join(appDir, 'app.json'));

class Renderer extends EventEmitter {
    constructor() {
        super();
        this.calls = [];
        Renderer.clients.push(this);
    }
    connect() {
        this.targets = 'panel:1920x720,map:1088x480';
        this.ready = true;
        this.emit('ready');
    }
    image(args) { this.calls.push(['image', args]); return 1; }
    pixels(ref, dirty, bytes) { this.calls.push(['pixels', bytes.length]); return true; }
    set(ref, rect) { this.calls.push(['set', rect]); }
    drop() { this.calls.push(['drop']); }
    close() { this.calls.push(['close']); this.ready = false; }
}
Renderer.clients = [];

const original = Module._load;
let implementation;
let badge;
try {
    Module._load = function (request, parent, isMain) {
        if (parent && path.dirname(parent.filename) === appDir) {
            if (request === './kit/mgu') return { run: value => { implementation = value; } };
            if (request === './cluster_render_client') return { ClusterRender: Renderer };
            if (request.startsWith('./kit/')) return require(path.join(runtimeDir, request.slice(6)));
        }
        return original.call(this, request, parent, isMain);
    };
    require(path.join(appDir, 'main'));
    badge = require(path.join(appDir, 'badge'));
} finally {
    Module._load = original;
}

const models = [].concat(...spec.screens[0].items.filter(row => row[1].startsWith('CL_MODEL')).map(row => row[3].slice(1)));
assert.strictEqual(models.length, new Set(models).size);
for (const model of ['M', 'M40i', 'X3 M', 'M40e', 'Mișu', 'M50', 'M60']) assert(models.includes(model));
for (const model of models) {
    const art = badge.plan(model);
    const raster = badge.draw(art);
    assert(raster.w <= 1920 && raster.h <= 720, model + ' must fit one texture');
    assert.strictEqual(raster.d[3], 0, model + ' must have a transparent background');
    assert(raster.d.some((value, index) => index % 4 === 3 && value === 255), model + ' must produce a visible emblem');
}

const misu = badge.draw(badge.plan('Mișu'));
assert(misu.d.subarray(Math.floor(misu.h * 0.83) * misu.w * 4).some((value, index) => index % 4 === 3 && value > 0),
    'the comma below ș remains visible under the cap-height badge');
assert.strictEqual(badge.plan('M').scale, 4, 'the standalone M has a 4× master texture');

async function main() {
    const app = new EventEmitter();
    const values = new Map(spec.settings.map(entry => [entry.key, entry.default]));
    const listeners = [];
    const settings = {
        get: key => values.get(key),
        set: (key, value) => { values.set(key, value); listeners.forEach(fn => fn(key, value)); },
        onChange: fn => listeners.push(fn),
    };
    const hooks = {};
    const signals = {
        watch: async (iface, instance, fields) => {
            Object.assign(hooks, fields);
            return { shutdown: async () => {} };
        },
    };
    const service = implementation.background({ app, settings, signals, spec });
    const actions = {};
    let onVisibility;
    const slider = new EventEmitter();
    const ui = {
        onClick: (id, action) => { actions[id] = action; },
        onVisible: fn => { onVisibility = fn; },
        comp: id => id === 'CL_SIZE' ? slider : null,
        isVisible: () => false,
    };
    implementation.start({ ui, app, settings, spec, background: service });
    actions.CL_ON();
    assert.strictEqual(Renderer.clients.length, 0, 'waits for READY');
    hooks.VehicleCondition({ statusConditionVehicle: 10 });
    const render = Renderer.clients[0];
    assert(render);
    const [create, frame] = render.calls;
    assert.deepStrictEqual([create[1].target, create[1].klass, create[1].contend], ['panel', 'overlay', 0]);
    assert.strictEqual(frame[1], create[1].iw * create[1].ih * 4);
    actions.CL_RIGHT();
    actions.CL_RIGHT();
    actions.CL_DOWN();
    assert.deepStrictEqual([values.get('x'), values.get('y')], [20, 10]);
    assert.strictEqual(render.calls.slice(-1)[0][1].x, create[1].x + 20);
    slider.emit('changed', 9);
    assert.strictEqual(render.calls.slice(-1)[0][1].h, 56);
    assert.strictEqual(render.calls.filter(call => call[0] === 'pixels').length, 1, 'reuse texture for move and resize');
    actions.CL_RESET();
    assert.deepStrictEqual([values.get('x'), values.get('y')], [0, 0]);
    actions.CL_MODEL3({ row: 1 });
    assert.strictEqual(values.get('logo'), 'M40e');
    assert.deepStrictEqual(render.calls.slice(-3).map(call => call[0]), ['drop', 'image', 'pixels']);
    render.emit('ready');
    assert.strictEqual(render.calls.filter(call => call[0] === 'pixels').length, 2, 'client retains existing texture');
    const custom = spec.screens[0].items.find(item => item[1] === 'CL_MODEL3')[3];
    actions.CL_MODEL3({ row: custom.indexOf('MHT Smecheroasa') });
    assert.strictEqual(values.get('logo'), 'MHT Smecheroasa');
    assert.deepStrictEqual(render.calls.slice(-3).map(call => call[0]), ['drop', 'image', 'pixels']);
    actions.CL_ON();
    assert.strictEqual(render.calls.slice(-1)[0][0], 'close');

    actions.CL_DEMO();
    assert.strictEqual(Renderer.clients.length, 1, 'waits for a fresh standstill sample');
    hooks.statusCarSpeed2({ speedVehicleCentreOfGravity: 0 });
    assert.strictEqual(Renderer.clients.length, 2);
    hooks.statusCarSpeed2({ speedVehicleCentreOfGravity: 6 });
    assert.strictEqual(Renderer.clients[1].calls.slice(-1)[0][0], 'close');
    actions.CL_DEMO();
    hooks.statusCarSpeed2({ speedVehicleCentreOfGravity: 0 });
    onVisibility('MAIN', false);
    assert.strictEqual(Renderer.clients[2].calls.slice(-1)[0][0], 'close');
    app.emit('shutdown');
    console.log('Cluster Logo catalog, textures, renderer lifecycle and controls passed (' + models.length + ' badges).');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
