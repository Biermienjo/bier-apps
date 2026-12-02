'use strict';
/**
 * seat_link.js - Bier Comfort's only way to the front seat modules (SMFA 0x6D driver, SMBF 0x6E passenger), over the
 * head unit's own diagnostic transport (TASU, kit/diag.js).
 *
 * Written from published facts only: the identifiers and byte layouts in snorkmitzumi's "Driving BMW G-series front
 * seats from the head unit" (CC BY-NC 4.0, https://github.com/snorkmitzumi/idrive-apps) and the seat-heating table in
 * NamelsMissing/mgu-apps docs/sgbd-seat-heating.md. No code from either is used.
 *
 * A gate lets out reads of a fixed list of identifiers and exactly two writes:
 *   2E D7 08 <motor 0-4> <action 0 stop / 1 plus / 2 minus> <power 1-100>     move one seat motor
 *   2E D7 14 <level 0-3> 00 00 00 00 00 00                                    seat heating level
 * Everything else is refused here, before it reaches the car (never the workshop modes, never a reset of the learned
 * positions: D719, DAFC, routines A703 / 4006, D72C, heating action 254).
 *
 * 0.5.4: also reads (never writes) the DSC (0x29) for easy exit's brake: brake pressure DBE5 / DB29 and pedal travel
 * DBF5 (identifiers as Bier Cockpit's brake indicator reads them).
 */

const MODULES = { driver: 0x6D, passenger: 0x6E };
const SIDES = ['driver', 'passenger'];
const DID = {
    index: [0xF1, 0x50], configHw: [0xD7, 0x00], configCoded: [0xD7, 0x01], positions: [0xD7, 0x02],
    init: [0xD7, 0x04], motors: [0xD7, 0x08], switches: [0xD7, 0x12], heatSwitch: [0xD7, 0x10], heat: [0xD7, 0x14],
};
const READABLE = Object.keys(DID).map((k) => DID[k][0] * 256 + DID[k][1]);
const MOVE = 0xD708, HEAT = 0xD714;
const DSC = 0x29;
const DSC_READABLE = [0xDBE5, 0xDB29, 0xDBF5];
const ACTION = { stop: 0, plus: 1, minus: 2 };

/** Whether this write may go to the car at all. data = the bytes after 2E. */
function allowedWrite(address, data) {
    if (address !== MODULES.driver && address !== MODULES.passenger) return false;
    if (!Array.isArray(data) || data.length < 2 || !data.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) return false;
    const did = data[0] * 256 + data[1], rest = data.slice(2);
    if (did === MOVE) return rest.length === 3 && rest[0] <= 4 && rest[1] <= 2 && rest[2] >= 1 && rest[2] <= 100;
    if (did === HEAT) return rest.length === 7 && rest[0] <= 3 && rest.slice(1).every((b) => b === 0);
    return false;
}

function allowedRead(address, data) {
    if (!Array.isArray(data) || data.length !== 2) return false;
    if (address === DSC) return DSC_READABLE.indexOf(data[0] * 256 + data[1]) >= 0;
    if (address !== MODULES.driver && address !== MODULES.passenger) return false;
    return READABLE.indexOf(data[0] * 256 + data[1]) >= 0;
}

const hex = (u) => (u ? Array.prototype.map.call(u, (v) => ('0' + v.toString(16)).slice(-2)).join(' ').toUpperCase() : 'no answer');

/**
 * The link. diag: kit/diag.js's Diag (physical()), replyTo: its reply matcher. heard(what, hex) is told every answer
 * (the Check page shows them). Requests go one at a time: the seat module and the transport turn a crowd away.
 */
function createLink(diag, replyTo, heard) {
    let chain = Promise.resolve();
    const queue = (job) => { const run = chain.then(job, job); chain = run.catch(() => {}); return run; };
    async function request(address, sid, data, timeoutMs) {
        try {
            return await diag.physical(address, sid, data, timeoutMs, replyTo(sid, data),
                { maxRetries: 0, callTimeoutMs: 1500, hardTimeoutMs: timeoutMs + 500 });
        } catch (e) {
            return null;            // the transport turned it away (busy): a missed answer, the caller tries again
        }
    }
    return {
        /** The data after 62 <DID>, or null (no answer, a refusal, or a DID the gate does not let out). side 'dsc': the DSC. */
        read(side, did) {
            const address = side === 'dsc' ? DSC : MODULES[side];
            if (!allowedRead(address, did)) return Promise.resolve(null);
            return queue(async () => {
                const u = await request(address, 0x22, did, side === 'dsc' ? 400 : 1200);
                if (heard) heard(side + ' ' + hex(did), hex(u));
                return u && u[0] === 0x62 && u[1] === did[0] && u[2] === did[1] ? u.slice(3) : null;
            });
        },
        /**
         * true when the module answered positively (6E <DID>); false for a refusal, no answer or a blocked write.
         * urgent (a STOP): sent at once, not behind the reads waiting in line.
         */
        write(side, data, urgent) {
            const address = MODULES[side];
            if (!allowedWrite(address, data)) return Promise.resolve(false);
            const job = async () => {
                const u = await request(address, 0x2E, data, 1200);
                if (heard) heard(side + ' write ' + hex(data), hex(u));
                return !!(u && u[0] === 0x6E && u[1] === data[0] && u[2] === data[1]);
            };
            return urgent ? job() : queue(job);
        },
    };
}

module.exports = { MODULES, DSC, SIDES, DID, ACTION, allowedWrite, allowedRead, createLink, hex };
