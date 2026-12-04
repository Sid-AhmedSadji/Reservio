const express = require('express');
const { randomUUID } = require('node:crypto');
const { internal } = require('./auth');
function appFor(name, health) {
    const app = express(); app.disable('x-powered-by');
    app.use(express.json({ limit: '128kb' }));
    app.use((req, res, next) => {
        req.correlationId = /^[a-zA-Z0-9-]{1,80}$/.test(req.get('X-Request-Id') || '') ? req.get('X-Request-Id') : randomUUID();
        res.set('X-Request-Id', req.correlationId);
        if (req.path.startsWith('/API/')) res.set('Cache-Control', 'no-store');
        next();
    });
    app.get('/live', (req, res) => res.json({ status: 'ok' }));
    app.get('/health', async (req, res) => {
        try { await health(); res.json({ status: 'ok', service: name }); }
        catch { res.status(503).json({ status: 'unavailable', service: name }); }
    });
    app.use('/internal', internal);
    return app;
}
async function listen(app, cleanup = async () => {}) {
    app.use((req, res) => res.status(404).json({ message: 'Route introuvable.' }));
    app.use(errorHandler);
    const server = require('node:http').createServer(app);
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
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
function errorHandler(error, req, res, next) {
        if (res.headersSent) return next(error);
        const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : error.code === 11000 ? 409 : 500;
        console.error(JSON.stringify({ event: 'request_error', correlationId: req.correlationId, status }));
        res.status(status).json({ message: error.safe && status < 500 ? error.message : status === 409 ? 'Conflit avec une donnée existante.' : status >= 500 ? 'Une erreur interne est survenue.' : 'Requête refusée ou invalide.' });
}
const fail = (status, message) => { throw Object.assign(new Error(message), { status, safe: true }); };
module.exports = { appFor, listen, fail, errorHandler };
