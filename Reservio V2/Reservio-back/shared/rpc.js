const { EJSON } = require('mongodb').BSON;
const { timingSafeEqual } = require('node:crypto');

const ports = { identity: 3001, catalogue: 3002, reservations: 3003, payments: 3004, notifications: 3005 };
function serviceUrl(service) {
    if (!Object.hasOwn(ports, service)) throw new Error('Service inconnu.');
    return process.env[`${service.toUpperCase()}_URL`] || `http://127.0.0.1:${ports[service]}`;
}
function internalAuth(req, res, next) {
    const expected = Buffer.from(process.env.INTERNAL_API_TOKEN || '');
    const provided = Buffer.from(req.get('X-Internal-Token') || '');
    if (expected.length < 32 || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
        return res.status(401).json({ message: 'Accès interne refusé.' });
    }
    next();
}
const send = (res, value) => res.type('application/json').send(EJSON.stringify(value));
const decode = req => EJSON.deserialize(req.body);

// EJSON preserves MongoDB identifiers and dates across the internal HTTP boundary.
async function rpc(service, route, { method = 'GET', body, authorization } = {}) {
    let response;
    try {
        response = await fetch(`${serviceUrl(service)}/internal${route}`, {
            method,
            headers: { 'Content-Type': 'application/json', 'X-Internal-Token': process.env.INTERNAL_API_TOKEN,
                ...(authorization ? { Authorization: authorization } : {}) },
            body: body === undefined ? undefined : EJSON.stringify(body),
            signal: AbortSignal.timeout(Number(process.env.RPC_TIMEOUT_MS || 5000)),
        });
    } catch {
        throw Object.assign(new Error(`Service ${service} indisponible.`), { status: 503 });
    }
    if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw Object.assign(new Error(detail.message || `Erreur du service ${service}.`), { status: response.status });
    }
    return EJSON.parse(await response.text());
}
module.exports = { rpc, send, decode, internalAuth, serviceUrl, ports };
