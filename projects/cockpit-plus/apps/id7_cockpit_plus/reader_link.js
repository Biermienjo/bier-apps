'use strict';
/**
 * reader_link.js - Waze's speed limit and alerts for Bier Cluster, asked of the Bier Route Reader tool
 * (0.15.0, Biermienjo/bier-apps). The reader reads the CarPlay screen; asking 'limit' / 'alert' over its socket takes
 * a short lease (it runs out by itself), the same two commands Bier Route sends. Nothing is asked while it is not
 * wanted; no reader just means no limit. Node 8.
 */
const net = require('net');

const SOCKET = '/run/waze-eta-reader/control.sock';
const LIMIT_TTL = 5500, ALERT_TTL = 3000, EVERY_MS = 600;

function request(command, socketPath) {
    return new Promise((resolve, reject) => {
        let result = '';
        const socket = net.createConnection(socketPath || SOCKET, () => socket.write(command + '\n'));
        socket.setTimeout(1500, () => socket.destroy(new Error('Request timed out')));
        socket.on('error', reject);
        socket.on('close', () => reject(new Error('Reader disconnected')));
        socket.on('data', (part) => { result += part.toString('utf8'); if (result.length > 4096) socket.destroy(new Error('Response too large')); });
        socket.on('end', () => { try { resolve(JSON.parse(result)); } catch (error) { reject(error); } });
    });
}

/** What an alert card says in a few words (kind: camera or alert, as the reader names them). */
function alertLabel(alert) {
    if (!alert) return null;
    const label = alert.kind === 'camera' ? 'Flitser' : 'Melding';
    return { label, distance: alert.distance || '' };
}

class ReaderLink {
    constructor(opts) {
        opts = opts || {};
        this.socketPath = opts.socketPath;
        this.request = opts.request || ((c) => request(c, this.socketPath));
        this.data = {};
        this.busy = false;
        this.lastAsk = 0;
        this.lastError = '';
    }

    /** Ask again when due and wanted. Returns at once; the answer arrives into this.data. */
    poll(now, wantLimit, wantAlert) {
        if (this.busy || now - this.lastAsk < EVERY_MS || (!wantLimit && !wantAlert)) return;
        this.busy = true; this.lastAsk = now;
        const run = async () => {
            if (wantLimit) this.data = Object.assign({}, this.data, await this.request('limit'));
            if (wantAlert) this.data = Object.assign({}, this.data, await this.request('alert'));
        };
        run().then(() => { this.lastError = ''; }).catch((e) => { this.lastError = e && e.code ? e.code : String(e && e.message); })
            .then(() => { this.busy = false; });
    }

    fresh(value, ttl, now) { return value && typeof value.at === 'number' && now >= value.at && now - value.at < ttl ? value : null; }

    /** The limit in km/h now, or null. */
    limit(now) { const v = this.fresh(this.data.limit, LIMIT_TTL, now); return v && typeof v.kmh === 'number' ? v.kmh : null; }

    /** The alert now ({label, distance}) or null. */
    alert(now) { return alertLabel(this.fresh(this.data.alert, ALERT_TTL, now)); }
}

module.exports = { ReaderLink, request, alertLabel, SOCKET };
