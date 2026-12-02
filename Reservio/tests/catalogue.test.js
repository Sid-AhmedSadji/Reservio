const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoClient, ObjectId } = require('mongodb');

process.env.PORT = '0';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017';

function freshModules() {
    for (const modulePath of ['../server', '../Modules/db', '../Modules/index',
        '../Modules/Reservation/bookingService', '../Modules/Catalogue/catalogueAccess', '../Modules/Auth/authMiddleware', '../Modules/Auth/resourceAccess', '../Modules/Auth/authRoutes', '../Modules/Auth/authControlers',
        '../Modules/Partenaire/partenaireAuth', '../Modules/Partenaire/partenaireControlers', '../Modules/Partenaire/partenaireRoutes',
        '../Modules/Paiement/paiementRoutes', '../Modules/Paiement/paiementControlers',
        '../Modules/Recherche/rechercheRoutes', '../Modules/Recherche/rechercheControlers',
        '../Modules/Reservation/reservationRoutes', '../Modules/Reservation/reservationControlers',
        '../Modules/Catalogue/catalogueRoutes', '../Modules/Catalogue/catalogueControlers']) {
        delete require.cache[require.resolve(modulePath)];
    }
}

for (const moduleName of ['catalogue', 'paiement', 'recherche', 'reservation']) {
test(`${moduleName} : CRUD HTTP, client partagé et fermeture après les requêtes en cours`, async (t) => {
    freshModules();
    // Ces tests HTTP ne doivent jamais contacter le SMTP configuré dans .env.
    t.mock.method(require('../Modules/Notification/confirmationEmails'), 'startEmailWorker', () => async () => {});
    const auth = require('../Modules/Partenaire/partenaireAuth');
    t.mock.method(auth, 'requirePartner', (req, res, next) => { req.partenaire = { _id: new ObjectId() }; next(); });
    const { createMemoryDatabase } = require('./helpers/memoryDatabase');
    const memory = createMemoryDatabase();
    const actorId = new ObjectId();
    const catalogueId = new ObjectId();
    const slotId = new ObjectId();
    if (moduleName === 'reservation') await memory.database.collection('catalogues').insertOne({ _id: catalogueId, titre: 'Test', prix: 25, partenaireId: actorId, creneaux: [{ _id: slotId, debut: new Date(Date.now()+3600000), fin: new Date(Date.now()+7200000) }] });
    let connections = 0;
    let closures = 0;
    let failRead = false;
    let releaseRead;
    let notifyRead;
    const readStarted = new Promise((resolve) => { notifyRead = resolve; });
    t.mock.method(MongoClient.prototype, 'connect', async function () { connections++; return this; });
    t.mock.method(MongoClient.prototype, 'db', () => ({ collection(name) {
        const collection = memory.database.collection(name);
        if (name !== `${moduleName}s`) return collection;
        return { ...collection, find(filter) { return { toArray: async () => {
            if (failRead) throw new Error('Erreur MongoDB simulee');
            if (releaseRead) { notifyRead(); await releaseRead.promise; assert.equal(closures, 0); }
            return collection.find(filter).toArray();
        } }; } };
    } }));
    t.mock.method(MongoClient.prototype, 'close', async () => { closures++; });
    const generalAuth = require('../Modules/Auth/authMiddleware');
    t.mock.method(generalAuth, 'requireUser', (req, res, next) => { req.utilisateur = { _id: actorId, role: 'partenaire', actif: true }; next(); });
    const { startServer, stopServer } = require('../server');
    const db = require('../Modules/db');
    try {
        const [server, client1, client2] = await Promise.all([
            startServer(), db.connectToMongoDB(), db.connectToMongoDB(),
        ]);
        assert.equal(client1, client2);
        assert.equal(connections, 1);
        const base = `http://127.0.0.1:${server.address().port}/API/V1/${moduleName}`;
        const request = (path = '', method = 'GET', body) => fetch(base + path, {
            method, headers: { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        assert.deepEqual(await (await request()).json(), []);
        const label = moduleName === 'reservation' ? 'nom' : 'titre';
        const editable = moduleName === 'recherche' ? 'zone' : 'description';
        const created = await request('', 'POST', { [label]: 'Services', [editable]: 'Exemple', montant: 2500, _id: 'ignore', ...(moduleName === 'reservation' ? { catalogueId: String(catalogueId), creneauId: String(slotId) } : {}) });
        assert.equal(created.status, 201);
        const catalogue = await created.json();
        assert.match(catalogue._id, /^[a-f0-9]{24}$/);
        assert.equal(catalogue[label], 'Services');
        assert.equal(created.headers.get('location'), `/API/V1/${moduleName}/${catalogue._id}`);
        assert.deepEqual(await (await request(`/${catalogue._id}`)).json(), catalogue);
        assert.equal((await (await request()).json()).length, 1);
        assert.equal((await request(`/${catalogue._id}`, 'PATCH', {})).status, 200);
        const updated = await (await request(`/${catalogue._id}`, 'PATCH', { [editable]: 'Modifiée', _id: 'ignore' })).json();
        assert.equal(updated._id, catalogue._id);
        assert.equal(updated[label], 'Services');
        assert.equal(updated[editable], 'Modifiée');
        for (const method of ['GET', 'PATCH', 'DELETE']) {
            assert.equal((await request('/invalide', method, method === 'PATCH' ? { nom: 'Test' } : undefined)).status, 400);
            assert.equal((await request(`/${new ObjectId()}`, method, method === 'PATCH' ? { nom: 'Test' } : undefined)).status, 404);
        }
        assert.equal((await request(`/${catalogue._id}`, 'DELETE')).status, 204);
        assert.deepEqual(await (await request()).json(), []);
        failRead = true;
        assert.equal((await request()).status, 500);
        failRead = false;
        let release;
        releaseRead = { promise: new Promise((resolve) => { release = resolve; }) };
        const pending = request();
        await readStarted;
        const stopping = stopServer();
        assert.equal(stopping, stopServer());
        assert.equal(closures, 0);
        release();
        assert.equal((await pending).status, 200);
        await stopping;
        assert.equal(closures, 1);
        assert.equal(connections, 1);
        assert.throws(() => db.getDb(), /connecté/);
    } finally {
        await stopServer();
    }
});

}

test('un échec MongoDB empêche le démarrage HTTP et ferme le client', async (t) => {
    freshModules();
    let closures = 0;
    t.mock.method(MongoClient.prototype, 'connect', async () => { throw new Error('Connexion refusée'); });
    t.mock.method(MongoClient.prototype, 'close', async () => { closures++; });
    const { startServer, stopServer } = require('../server');
    await assert.rejects(startServer(), /Connexion refusée/);
    await stopServer();
    assert.equal(closures, 1);
});
