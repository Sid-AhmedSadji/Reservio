const { existsSync } = require('node:fs');
const path = require('node:path');
const express = require('express');
const { BSON } = require('mongodb');
const db = require('./db');
const { internalAuth, ports } = require('./rpc');

function loadEnvironment() {
    const file = path.join(__dirname, '..', '.env');
    if (existsSync(file)) process.loadEnvFile(file);
}
loadEnvironment();

function createService(name) {
    if ((process.env.INTERNAL_API_TOKEN || '').length < 32) throw new Error('INTERNAL_API_TOKEN doit contenir au moins 32 caractères. Exécuter npm run setup.');
    process.env.MONGODB_DB_NAME ||= `reservio_v2_${name}`;
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json({ limit: '256kb' }));
    app.get('/health', async (req, res) => {
        try { await db.getDb().command({ ping: 1 }); res.json({ status: 'ok', service: name }); }
        catch { res.status(503).json({ status: 'unavailable', service: name }); }
    });
    app.use('/internal', internalAuth);
    return app;
}

function errors(app) {
    app.use((req, res) => res.status(404).json({ message: 'Route introuvable.' }));
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        const status = error instanceof BSON.BSONError ? 400 : error.status || 500;
        if (status >= 500) console.error(error.message);
        res.status(status).json({ message: status === 500 ? 'Une erreur interne est survenue.' : error.type === 'entity.parse.failed' ? 'Corps JSON invalide.' : error.message });
    });
}

async function startService(name, app, initialize = async () => {}, worker, cleanup = async () => {}) {
    errors(app);
    let server, stopWorker;
    try {
        await db.connectToMongoDB();
        await initialize(db.getDb());
        server = await new Promise((resolve, reject) => {
            const listener = app.listen(Number(process.env.PORT || ports[name]), process.env.HOST || '0.0.0.0', () => resolve(listener));
            listener.once('error', reject);
        });
        stopWorker = worker?.(db.getDb());
        console.log(`${name} prêt sur le port ${server.address().port}`);
    } catch (error) {
        await cleanup(); await db.disconnectFromMongoDB(); throw error;
    }
    let stopping;
    const stop = () => stopping ||= (async () => {
        await new Promise(resolve => {
            const timer = setTimeout(() => server.closeAllConnections(), 10000); timer.unref();
            server.close(() => { clearTimeout(timer); resolve(); });
        });
        await stopWorker?.(); await cleanup(); await db.disconnectFromMongoDB();
    })();
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().catch(console.error));
    return { server, stop };
}

function workerLoop(task, interval = Number(process.env.WORKER_INTERVAL_MS || 5000)) {
    let active;
    const tick = () => {
        if (active) return;
        active = Promise.resolve().then(task).catch(error => console.error(`Reprise différée : ${error.message}`)).finally(() => { active = null; });
    };
    tick(); const timer = setInterval(tick, interval); timer.unref();
    return async () => { clearInterval(timer); await active; };
}
module.exports = { createService, startService, errors, workerLoop, loadEnvironment };
