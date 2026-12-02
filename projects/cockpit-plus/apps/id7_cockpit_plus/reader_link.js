'use strict';
/**
 * reader_link.js - Waze's speed limit and alerts for Bier Cluster, asked of the Bier Route Reader tool
 * (0.15.0, Biermienjo/bier-apps). The reader reads the CarPlay screen; asking 'limit' / 'alert' over its socket takes
 * a short lease (it runs out by itself), the same two commands Bier Route sends. Nothing is asked while it is not
 * wanted; no reader just means no limit. Node 8.
 */
const net = require('net');

const SOCKET = '/run/waze-eta-reader/control.sock';
const LIMIT_TTL = 5500, ALERT_TTL = 3000, ETA_TTL = 120000, TURN_TTL = 6500, EVERY_MS = 150;   // 0.16.6: was 400 ms
// a reader that says when it last saw the arrival card (0.5.7): an arrival not seen for this long is a route that ended
const ETA_UNSEEN = 20000;
// 0.16.1: a limit the reader read is kept this long while no new one comes (Waze shows the sign all the time, but the
// reader does not read it on every picture); a different limit replaces it at once
const LIMIT_HOLD = 20000;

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
    return { label, distance: alert.distance || '', seen: alert.seen || alert.at, kind: alert.kind };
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
    poll(now, wantLimit, wantAlert, wantNav) {
        if (this.busy || now - this.lastAsk < EVERY_MS || (!wantLimit && !wantAlert && !wantNav)) return;
        this.busy = true; this.lastAsk = now;
        // 0.16.6: one request, 'bier' (reader 0.5.6 and later): Bier Cluster's own lease for arrival, turns, limit and
        // alerts, and the flag that tells Bier Route to leave the cluster to us. Was four requests one after another
        // every 400 ms; now one every 150 ms, so a new turn reaches the cluster sooner.
        const run = async () => { this.data = Object.assign({}, this.data, await this.request('bier')); };
        run().then(() => { this.lastError = ''; }).catch((e) => { this.lastError = e && e.code ? e.code : String(e && e.message); })
            .then(() => { this.busy = false; });
    }

    fresh(value, ttl, now) { return value && typeof value.at === 'number' && now >= value.at && now - value.at < ttl ? value : null; }

    /** The limit in km/h now, or null: the reader's newest, or the last one it read within LIMIT_HOLD. */
    limit(now) {
        const v = this.fresh(this.data.limit, LIMIT_TTL, now);
        if (v && typeof v.kmh === 'number') {
            if (!this.held || this.held.kmh !== v.kmh || v.at > this.held.at) this.held = { kmh: v.kmh, at: v.at };
            return v.kmh;
        }
        return this.held && now - this.held.at >= 0 && now - this.held.at < LIMIT_HOLD ? this.held.kmh : null;
    }

    /**
     * The arrival as { text, remain } or null. routeKnown: the car itself knows a route (Waze's guidance through CarPlay);
     * then the reader's last arrival stays (up to ETA_TTL) when the card was not seen for a while, so the bar does not
     * flip to Cockpit's own, differently rounded numbers. Without a route it goes after ETA_UNSEEN (0.16.1).
     */
    eta(now, routeKnown) {
        const v = this.fresh(this.data.eta, ETA_TTL, now);
        if (v && !routeKnown && typeof v.seen === 'number' && now - v.seen > ETA_UNSEEN) return null;
        return v ? { text: v.arrival || '', remain: [v.duration, v.distance].filter(Boolean).join(' \u00B7 ') } : null;
    }

    /** The next turn as { kind, exit, dist, road } or null. */
    turn(now) {
        const v = this.fresh(this.data.turn, TURN_TTL, now);
        return v ? { kind: v.kind, exit: v.exit, dist: v.distance || '', road: '', seen: v.seen || v.at } : null;
    }

    /** 0.16.8: the turn as the reader gave it (kind, exit, distance, lanes, seen), for Bier Route's HUD card. */
    rawTurn(now) { return this.fresh(this.data.turn, TURN_TTL, now) || null; }

    /** The alert now ({label, distance}) or null. */
    alert(now) { return alertLabel(this.fresh(this.data.alert, ALERT_TTL, now)); }
}

module.exports = { ReaderLink, request, alertLabel, SOCKET };
