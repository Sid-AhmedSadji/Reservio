const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createServer } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { createClient } = require('redis');
const { MongoClient, ObjectId } = require('mongodb');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createCatalogueCache } = require('../Modules/Catalogue/catalogueCache');
const url = process.env.REDIS_TEST_URL || 'redis://127.0.0.1:6379';

async function fixture(t, options = {}) {
    const namespace = `reservio:test:${randomUUID()}`;
    const client = createClient({ url, socket: { connectTimeout: 500, reconnectStrategy: false } });
    client.on('error', () => {});
    await client.connect();
    const cache = createCatalogueCache({ url, namespace, ...options });
    t.after(async () => {
        await cache.close();
        // Nettoyage limité au préfixe unique de ce test, jamais FLUSHDB.
        for await (const keys of client.scanIterator({ MATCH: `${namespace}:*`, COUNT: 100 })) {
            if (keys.length) await client.del(keys);
        }
        client.destroy();
    });
    return { cache, client, namespace };
}

test('Redis : MISS puis HIT, critères distincts et expiration', async t => {
    const { cache } = await fixture(t, { ttl: 1 });
    let reads = 0;
    const loader = async () => [{ titre: `Lecture ${++reads}` }];
    assert.equal((await cache.read({ q: 'a' }, loader)).status, 'MISS');
    assert.equal((await cache.read({ q: 'a' }, loader)).status, 'HIT');
    assert.equal(reads, 1);
    assert.equal((await cache.read({ q: 'b' }, loader)).status, 'MISS');
    await delay(1100);
    assert.equal((await cache.read({ q: 'a' }, loader)).status, 'MISS');
    assert.equal(reads, 3);
});

test('Redis : une lecture lente ne rétablit pas les résultats invalidés', async t => {
    const { cache } = await fixture(t);
    let release, started;
    const ready = new Promise(resolve => { started = resolve; });
    const pending = cache.read({ q: 'race' }, () => new Promise(resolve => {
        release = () => resolve([{ titre: 'ancien' }]); started();
    }));
    await ready;
    await cache.invalidate();
    release();
    await pending;
    const fresh = await cache.read({ q: 'race' }, async () => [{ titre: 'nouveau' }]);
    assert.equal(fresh.status, 'MISS');
    assert.equal(fresh.rows[0].titre, 'nouveau');
});

test('Redis : éviction de la génération et contenu corrompu', async t => {
    const { cache, client, namespace } = await fixture(t, { retryMs: 0 });
    await cache.read({}, async () => [{ titre: 'ancien' }]);
    await client.del(`${namespace}:generation`);
    const fresh = await cache.read({}, async () => [{ titre: 'nouveau' }]);
    assert.equal(fresh.status, 'MISS');
    assert.equal(fresh.rows[0].titre, 'nouveau');
    const generation = await client.get(`${namespace}:generation`);
    for await (const keys of client.scanIterator({ MATCH: `${namespace}:${generation}:*` })) {
        for (const key of keys) await client.set(key, 'invalid json');
    }
    const fallback = await cache.read({}, async () => [{ titre: 'MongoDB' }]);
    assert.equal(fallback.status, 'BYPASS');
    assert.equal(fallback.rows[0].titre, 'MongoDB');
});

test('Redis : panne, reprise, absence de cache et erreurs MongoDB', async t => {
    let lastClient;
    const { cache } = await fixture(t, { retryMs: 0, clientFactory: options => {
        lastClient = createClient(options); return lastClient;
    } });
    const loader = async () => [{ titre: 'ancien' }];
    await cache.read({}, loader);
    lastClient.emit('error', new Error('Panne simulée'));
    const recovered = await cache.read({}, async () => [{ titre: 'nouveau' }]);
    assert.equal(recovered.status, 'MISS');
    assert.equal(recovered.rows[0].titre, 'nouveau');
    await assert.rejects(cache.read({ q: 'failure' }, async () => { throw new Error('MongoDB KO'); }), /MongoDB KO/);
    const disabled = createCatalogueCache({ namespace: 'disabled' });
    assert.equal((await disabled.read({}, loader)).status, 'BYPASS');
    await disabled.close();
});

test('Redis : un serveur qui ne répond pas ne bloque pas MongoDB', async () => {
    const sockets = new Set();
    const server = createServer(socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const cache = createCatalogueCache({ url: `redis://127.0.0.1:${server.address().port}`, namespace: 'timeout' });
    try {
        const start = Date.now();
        assert.equal((await cache.read({}, async () => [])).status, 'BYPASS');
        assert.ok(Date.now() - start < 2000, 'Le délai de connexion doit être borné');
    } finally {
        await cache.close();
        for (const socket of sockets) socket.destroy();
        await new Promise(resolve => server.close(resolve));
    }
});

test('HTTP + MongoDB + Redis : recherche et invalidation après chaque écriture', { timeout: 180000 }, async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    let server;
    const actorId = new ObjectId();
    const cache = require('../Modules/Catalogue/catalogueCache');
    const db = require('../Modules/db');
    t.mock.method(require('../Modules/Auth/authMiddleware'), 'requireUser', (req, res, next) => {
        req.utilisateur = { _id: actorId, role: 'partenaire', nom: 'Test' }; next();
    });
    const { app } = require('../server');
    process.env.REDIS_URL = url;
    process.env.MONGODB_URI = mongo.getUri();
    process.env.MONGODB_DB_NAME = `cache_test_${randomUUID()}`;
    try {
        await cache.close();
        await client.connect();
        const database = client.db(process.env.MONGODB_DB_NAME);
        t.mock.method(db, 'getDb', () => database);
        server = app.listen(0, '127.0.0.1');
        await new Promise(resolve => server.once('listening', resolve));
        const base = `http://127.0.0.1:${server.address().port}/API/V1/catalogue`;
        const request = (path = '', method = 'GET', body) => fetch(base + path, {
            method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
        });
        const search = '?q=restaurant&zone=Paris';
        assert.equal((await request(search)).headers.get('X-Cache'), 'MISS');
        assert.equal((await request(search)).headers.get('X-Cache'), 'HIT');
        const created = await request('', 'POST', { titre: 'Restaurant', zone: 'Paris', prix: 25 });
        assert.equal(created.status, 201);
        const offer = await created.json();
        let response = await request(search);
        assert.equal(response.headers.get('X-Cache'), 'MISS');
        assert.equal((await response.json()).length, 1);
        assert.equal((await request(search)).headers.get('X-Cache'), 'HIT');
        assert.equal((await request(`/${offer._id}`, 'PATCH', { prix: 30 })).status, 200);
        response = await request(search);
        assert.equal(response.headers.get('X-Cache'), 'MISS');
        assert.equal((await response.json())[0].prix, 30);
        const debut = new Date(Date.now() + 3600000).toISOString();
        const fin = new Date(Date.now() + 7200000).toISOString();
        assert.equal((await request(`/${offer._id}/creneaux`, 'POST', { debut, fin })).status, 201);
        response = await request(search);
        assert.equal(response.headers.get('X-Cache'), 'MISS');
        assert.equal((await response.json())[0].creneaux.length, 1);
        assert.equal((await request(`/${offer._id}/planning`)).headers.get('X-Cache'), null);
        assert.equal((await request(`/${offer._id}`, 'DELETE')).status, 204);
        response = await request(search);
        assert.equal(response.headers.get('X-Cache'), 'MISS');
        assert.deepEqual(await response.json(), []);
        assert.equal((await request('?q=' + 'x'.repeat(201))).status, 400);
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        await cache.close();
        await client.close();
        await mongo.stop();
    }
});
