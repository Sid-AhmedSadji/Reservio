const express = require('express');
const { randomUUID } = require('node:crypto');
const metrics = require('prom-client');
const { internal } = require('./auth');
metrics.collectDefaultMetrics();
const requests = new metrics.Counter({ name: 'reservio_http_requests_total', help: 'HTTP requests', labelNames: ['service', 'method', 'route', 'status'] });
function appFor(name, health) {
    const app = express(); app.disable('x-powered-by');
    app.use(express.json({ limit: '128kb' }));
    app.use((req, res, next) => {
        req.correlationId = /^[a-zA-Z0-9-]{1,80}$/.test(req.get('X-Request-Id') || '') ? req.get('X-Request-Id') : randomUUID();
        res.set('X-Request-Id', req.correlationId);
        res.on('finish', () => requests.inc({ service: name, method: req.method, route: req.route?.path || 'other', status: res.statusCode }));
        next();
    });
    app.get('/live', (req, res) => res.json({ status: 'ok' }));
    app.get('/health', async (req, res) => {
        try { await health(); res.json({ status: 'ok', service: name }); }
        catch { res.status(503).json({ status: 'unavailable', service: name }); }
    });
    app.get('/metrics', async (req, res) => res.type(metrics.register.contentType).send(await metrics.register.metrics()));
    app.use('/internal', internal);
    return app;
}
async function listen(app, cleanup = async () => {}) {
    app.use((req, res) => res.status(404).json({ message: 'Route introuvable.' }));
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        const status = error.status || (error.code === '23505' || error.code === 11000 ? 409 : 500);
        console.error(JSON.stringify({ event: 'request_error', correlationId: req.correlationId, status, message: error.message }));
        res.status(status).json({ message: status === 500 ? 'Une erreur interne est survenue.' : error.message });
    });
    const server = process.env.TLS_DIR
        ? require('node:https').createServer({ ...require('./tls').clientOptions(), requestCert: true, rejectUnauthorized: true }, app)
        : require('node:http').createServer(app);
    server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log(`${process.env.SERVICE_NAME} prêt`));
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
        if (stopping) return; stopping = true;
        server.close(); server.closeIdleConnections();
        const timer = setTimeout(() => process.exit(1), 20000); timer.unref();
        await cleanup(); clearTimeout(timer); process.exit(0);
    });
    return server;
}
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
module.exports = { appFor, listen, fail };
