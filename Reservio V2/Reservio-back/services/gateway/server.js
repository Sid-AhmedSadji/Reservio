const express = require('express');
const { randomUUID } = require('node:crypto');
const { loadEnvironment } = require('../../shared/runtime');
const { serviceUrl } = require('../../shared/rpc');
loadEnvironment();
const app = express();
app.disable('x-powered-by');
const routes = { auth: 'identity', partenaire: 'identity', catalogue: 'catalogue', recherche: 'catalogue', reservation: 'reservations', paiement: 'payments', notification: 'notifications' };
app.get('/', (req, res) => res.json({ message: 'Réservio V2 — API microservices' }));
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'gateway' }));
app.get('/ready', async (req, res) => {
    const checks = await Promise.all([...new Set(Object.values(routes))].map(async name => {
        try { const response = await fetch(`${serviceUrl(name)}/health`, { signal: AbortSignal.timeout(2000) }); return [name, response.ok]; }
        catch { return [name, false]; }
    }));
    res.status(checks.every(([, ok]) => ok) ? 200 : 503).json(Object.fromEntries(checks));
});
// Only known public resources are forwarded. Internal headers are never copied.
app.use(async (req, res) => {
    const match = /^\/API\/V1\/([a-z]+)(?:\/|\?|$)/.exec(req.originalUrl);
    const service = match && routes[match[1]];
    if (!service) return res.status(404).json({ message: 'Route introuvable.' });
    const headers = { 'X-Request-Id': randomUUID() };
    for (const key of ['authorization', 'content-type', 'idempotency-key']) if (req.headers[key]) headers[key] = req.headers[key];
    try {
        const response = await fetch(serviceUrl(service) + req.originalUrl, {
            method: req.method, headers, redirect: 'manual',
            ...(!['GET', 'HEAD'].includes(req.method) ? { body: req, duplex: 'half' } : {}),
            signal: AbortSignal.timeout(Number(process.env.GATEWAY_TIMEOUT_MS || 15000)),
        });
        res.status(response.status);
        for (const key of ['content-type', 'location', 'cache-control', 'x-cache', 'retry-after']) {
            const value = response.headers.get(key); if (value) res.set(key, value);
        }
        res.send(Buffer.from(await response.arrayBuffer()));
    } catch {
        res.status(503).json({ message: `Service ${service} indisponible. Réessayez dans quelques instants.` });
    }
});
const server = app.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () => console.log(`gateway prête sur le port ${server.address().port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    const timer = setTimeout(() => server.closeAllConnections(), 10000); timer.unref();
    server.close(() => clearTimeout(timer));
});
