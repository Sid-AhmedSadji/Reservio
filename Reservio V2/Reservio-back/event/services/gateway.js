const express = require('express');
const { appFor, listen } = require('../shared/http');
const { authenticate } = require('../shared/auth');
const { Dependency } = require('../shared/resilience');
const { createClient } = require('redis');
async function main() {
    const app = appFor('gateway', async () => {});
    const redis = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true, socket: { connectTimeout: 2000, reconnectStrategy: retries => Math.min(30000, 300 * 2 ** Math.min(retries, 6)) } });
    redis.on('error', () => {}); redis.connect().catch(() => {});
    const gates = new Map();
    const route = (req) => {
        const resource = /^\/API\/V1\/([a-z]+)(?:\/|\?|$)/.exec(req.originalUrl)?.[1];
        if (resource === 'catalogue' && !['GET', 'HEAD'].includes(req.method)) return 'partners';
        if (resource === 'paiement' && req.method === 'POST') return 'reservations';
        return { auth: 'identity', partenaire: 'identity', catalogue: 'catalogue', recherche: 'catalogue', reservation: 'reservations', paiement: 'payments', notification: 'notifications' }[resource];
    };
    app.use('/API', (req, res, next) => {
        if (req.method === 'GET' && (/^\/API\/V1\/catalogue(?:\/|\?|$)/.test(req.originalUrl) || /^\/API\/V1\/auth\/(config|installation)(?:\?|$)/.test(req.originalUrl))) return next();
        authenticate(req, res, next);
    });
    app.use('/API', async (req, res, next) => {
        // The WAF is the only published entry point. User identity, when known,
        // is the rate-limit key, so all users behind a proxy do not share a quota.
        const key = `rate:${req.utilisateur?._id || req.ip}:${Math.floor(Date.now() / 60000)}`;
        try {
            const client = redis.withCommandOptions({ timeout: 500 });
            const count = await client.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n", { keys: [key], arguments: [] });
            if (count > Number(process.env.RATE_LIMIT_PER_MINUTE || 300)) return res.status(429).set('Retry-After', '60').json({ message: 'Trop de demandes. Réessayez dans une minute.' });
        } catch {
            // Public browsing remains available; writes fail closed.
            if (!['GET', 'HEAD'].includes(req.method)) return res.status(503).json({ message: 'Contrôle de débit temporairement indisponible.' });
        }
        next();
    });
    app.use('/API', async (req, res) => {
        const service = route(req);
        if (!service) return res.status(404).json({ message: 'Route introuvable.' });
        if (!gates.has(service)) gates.set(service, new Dependency({ timeout: 5000, limit: 32 }));
        try {
            const result = await gates.get(service).run(async signal => {
                const headers = { 'Content-Type': 'application/json', 'X-Request-Id': req.correlationId };
                if (req.get('Authorization')) headers.Authorization = req.get('Authorization');
                if (req.get('Idempotency-Key')) headers['Idempotency-Key'] = req.get('Idempotency-Key');
                const response = await require('../shared/tls').tlsFetch(process.env[`${service.toUpperCase()}_URL`] + req.originalUrl, {
                    method: req.method, headers, signal,
                    body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body || {}),
                });
                const body = await response.text();
                if (response.status >= 500) throw Object.assign(new Error('Service indisponible.'), { status: response.status });
                return { response, body };
            }, { idempotent: ['GET', 'HEAD'].includes(req.method) });
            for (const h of ['content-type', 'cache-control', 'location', 'x-degraded']) if (result.response.headers.get(h)) res.set(h, result.response.headers.get(h));
            res.status(result.response.status).send(result.body);
        } catch (error) { res.status(error.status || 503).json({ message: `Service ${service} temporairement indisponible.`, correlationId: req.correlationId }); }
    });
    await listen(app, async () => { if (redis.isOpen) redis.destroy(); });
}
module.exports = { main };
