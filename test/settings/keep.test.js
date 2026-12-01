'use strict';
// Nathan's rule: an update never makes him set things up again. For every app's kit: what was saved stays, a new
// setting starts at its default, a save is whole or not at all, and no update adds a reset of a saved choice.
// From the repo root: node test/settings/keep.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '../..');

const KITS = {
    cockpit: 'projects/cockpit-plus/vendor/cauliflowermossgrape-idrive7-apps/kit/runtime/mgu.js',
    'sound-drive': 'projects/sound-drive/kit/runtime/mgu.js',
    'side-view': 'projects/side-view/kit/runtime/mgu.js',
};
Object.keys(KITS).forEach((name) => {
    const src = fs.readFileSync(path.join(root, KITS[name]), 'utf8');
    const from = src.indexOf('class Settings {'), to = src.indexOf('\n}\n', from) + 3;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
    const renamed = [], seen = Object.assign({}, fs, {
        writeFileSync: (f, t) => { assert.ok(String(f) !== path.join(dir, 'settings.json'), name + ': never writes over the saved file itself'); fs.writeFileSync(f, t); },
        renameSync: (a, b) => { renamed.push(b); fs.renameSync(a, b); },
    });
    const Settings = new Function('fs', 'path', 'DATA_DIR', 'log', src.slice(from, to) + '\nreturn Settings;')(seen, path, dir, { warn: assert.fail, error: assert.fail });
    const old = [{ key: 'size', type: 'number', default: 1 }];
    const first = new Settings(old);
    first.set('size', 7);
    first.set('blackBoxes', [{ x: 40 }]);            // a layout the app saves itself, not in app.json
    const updated = new Settings(old.concat([{ key: 'added', type: 'bool', default: true }, { key: 'other', type: 'number', default: 3 }]));
    assert.strictEqual(updated.get('size'), 7, name);
    assert.deepStrictEqual(updated.get('blackBoxes'), [{ x: 40 }], name);
    assert.strictEqual(updated.get('added'), true, name);
    updated.set('other', 4);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).blackBoxes, [{ x: 40 }], name);
    assert.ok(renamed.length >= 3, name + ': a save is a new file renamed into place');
    fs.readdirSync(dir).forEach((f) => assert.strictEqual(f, 'settings.json', name + ': nothing left behind'));
    console.log('ok   ' + name + ': saved settings and layouts survive an update, saved whole');
});

// "reset": n in app.json throws a saved choice away once. These came with Cockpit+ and have run; add none.
const KNOWN = { id7_cockpit_plus: 'cornerRightDisplay:2 clusterSpeedOverlay:2 etaPillPlate:2 gearDisplay:2 hudLine1:2 hudLine2:2 hudNavMode:2 mapBezelFeather:5 mapHostMode:5 turnCardPlate:2' };
['projects/cockpit-plus/apps', 'projects/sound-drive/apps', 'projects/side-view/apps'].forEach((apps) => {
    fs.readdirSync(path.join(root, apps)).forEach((app) => {
        const file = path.join(root, apps, app, 'app.json');
        if (!fs.existsSync(file)) return;
        const found = (JSON.parse(fs.readFileSync(file, 'utf8')).settings || []).filter((s) => s.reset).map((s) => s.key + ':' + s.reset);
        assert.deepStrictEqual(found.sort(), (KNOWN[app] ? KNOWN[app].split(' ') : []).sort(), app + ': a reset wipes what Nathan chose');
    });
});
console.log('ok   no app resets a saved choice');
