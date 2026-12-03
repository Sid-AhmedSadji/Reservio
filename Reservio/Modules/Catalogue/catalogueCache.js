const { createHash, randomUUID } = require('node:crypto');
const { createClient } = require('redis');

// Une génération rend toutes les anciennes recherches inaccessibles sans KEYS/SCAN.
// Une lecture démarrée avant une modification ne peut remplir que l'ancienne génération.
function createCatalogueCache({ url, namespace, ttl = 30, clientFactory = createClient, retryMs = 5000 }) {
    let client;
    let connecting;
    let retryAt = 0;
    let closed = false;
    const generationKey = `${namespace}:generation`;
    const command = connection => connection.withCommandOptions({ timeout: 150, rejectInFlight: true });
    function discard(connection) {
        if (connection?.isOpen) connection.destroy();
        if (client === connection) client = undefined;
        retryAt = Date.now() + retryMs;
    }
    async function connection() {
        if (!url || closed || Date.now() < retryAt) return null;
        if (connecting) return connecting;
        if (client?.isReady) return client;
        connecting = (async () => {
            let candidate;
            try {
                candidate = clientFactory({ url, disableOfflineQueue: true,
                    socket: { connectTimeout: 300, reconnectStrategy: false } });
                candidate.on('error', () => discard(candidate));
                client = candidate;
                let timer;
                try {
                    await Promise.race([
                        candidate.connect(),
                        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Redis connection timeout')), 500); }),
                    ]);
                } finally { clearTimeout(timer); }
                // Invalider aussi après une panne : des écritures ont pu réussir sans Redis.
                await command(candidate).set(generationKey, randomUUID());
                if (closed) { discard(candidate); return null; }
                return candidate;
            } catch {
                discard(candidate);
                return null;
            }
        })();
        try { return await connecting; } finally { connecting = undefined; }
    }
    async function read(criteria, loader) {
        const current = await connection();
        let key;
        if (current) {
            try {
                let generation = await command(current).get(generationKey);
                if (!generation) {
                    // NX rétablit une génération unique si Redis l'a évincée de sa mémoire.
                    await command(current).set(generationKey, randomUUID(), { NX: true });
                    generation = await command(current).get(generationKey);
                }
                if (!generation) throw new Error('Missing cache generation');
                const digest = createHash('sha256').update(JSON.stringify(criteria)).digest('hex');
                key = `${namespace}:${generation}:${digest}`;
                const cached = await command(current).get(key);
                if (cached !== null) {
                    const rows = JSON.parse(cached);
                    if (!Array.isArray(rows)) throw new Error('Invalid cached catalogue');
                    return { rows, status: 'HIT' };
                }
            } catch { discard(current); key = undefined; }
        }
        // Les erreurs MongoDB sont propagées et jamais mises en cache.
        const rows = await loader();
        if (key && current.isReady) {
            try {
                await command(current).set(key, JSON.stringify(rows), { EX: ttl });
                return { rows, status: 'MISS' };
            } catch { discard(current); }
        }
        return { rows, status: 'BYPASS' };
    }
    async function invalidate() {
        const current = await connection();
        if (!current) return;
        try { await command(current).set(generationKey, randomUUID()); }
        catch { discard(current); }
    }
    async function close() {
        closed = true;
        if (connecting) await connecting;
        if (client?.isOpen) client.destroy();
        client = undefined;
    }
    return { read, invalidate, close };
}

let cache;
function getCache() {
    if (!cache) {
        const scope = createHash('sha256').update(`${process.env.MONGODB_URI || ''}|${process.env.MONGODB_DB_NAME || 'reservio'}`).digest('hex').slice(0, 16);
        const configuredTtl = Number(process.env.REDIS_CACHE_TTL_SECONDS || 30);
        cache = createCatalogueCache({
            url: process.env.REDIS_URL,
            namespace: `reservio:catalogue:v1:${scope}`,
            ttl: Number.isInteger(configuredTtl) && configuredTtl > 0 ? configuredTtl : 30,
        });
    }
    return cache;
}
module.exports = {
    createCatalogueCache,
    read: (...args) => getCache().read(...args),
    invalidate: () => getCache().invalidate(),
    async close() { if (cache) await cache.close(); cache = undefined; },
};
