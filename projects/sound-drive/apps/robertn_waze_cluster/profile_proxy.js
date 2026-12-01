// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/**
 * profile_proxy.js - the driver profile for profile_sync.js's sessionReader, over the kit's signals. Upstream used
 * the SDK's typed proxy (oap-sdk/src/someip/someipBuilders), which a kit package does not carry; this gives the part
 * of it the reader uses. SessionManager is among every kit app's proxies (kit/tools/build.py). Node 8.
 */
const READ_MS = 3000;

function profileBuilders(signals, log, field, event) {
    return {
        buildTypedProxy(iface, instance) {
            return signals.proxy(iface, instance).then((p) => {
                const typed = { init: () => Promise.resolve(), waitUntilAvailable: () => Promise.resolve() };
                typed[field] = { getValue: () => p.getValue(field, READ_MS) };
                typed[event] = { subscribe: (cb) => signals.on(p, event, cb, log) };
                return typed;
            });
        },
    };
}

module.exports = { profileBuilders };
