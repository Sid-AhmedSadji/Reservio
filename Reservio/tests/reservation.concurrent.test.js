const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { MongoClient, ObjectId } = require('mongodb');
const db = require('../Modules/db');
const { initializeBookings } = require('../Modules/Reservation/bookingService');
const { tokenHash } = require('../Modules/Partenaire/partenaireModel');

test('16 requêtes simultanées sur un créneau : une réservation acceptée, 15 conflits', { timeout: 180000 }, async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    let server;
    try {
        await client.connect(); const database = client.db('concurrent_booking_test');
        t.mock.method(db, 'getDb', () => database);
        await initializeBookings(database);
        const catalogueId = new ObjectId(); const creneauId = new ObjectId();
        await database.collection('catalogues').insertOne({ _id: catalogueId, titre: 'Test concurrence', prix: 25,
            partenaireId: new ObjectId(), creneaux: [{ _id: creneauId, debut: new Date(Date.now() + 86400000), fin: new Date(Date.now() + 90000000) }] });
        const tokens = [];
        for (let i = 0; i < 16; i++) {
            const user = { _id: new ObjectId(), nom: `Client ${i}`, email: `client${i}@example.com`, role: 'usager', actif: true };
            const token = randomBytes(32).toString('hex'); tokens.push(token);
            await database.collection('partenaires').insertOne(user);
            await database.collection('sessionsPartenaires').insertOne({ partenaireId: user._id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 3600000) });
        }
        // app.listen ne lance ni connexion à la base du .env ni traitement SMTP.
        server = require('../server').app.listen(0);
        await new Promise(resolve => server.once('listening', resolve));
        const url = `http://127.0.0.1:${server.address().port}/API/V1/reservation`;
        const responses = await Promise.all(tokens.map(token => fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ catalogueId: String(catalogueId), creneauId: String(creneauId), nombrePersonnes: 1 }),
        })));
        assert.equal(responses.filter(response => response.status === 201).length, 1);
        assert.equal(responses.filter(response => response.status === 409).length, 15);
        const winner = await responses.find(response => response.status === 201).json();
        const saved = await database.collection('reservations').find({ catalogueId, creneauId }).toArray();
        assert.equal(saved.length, 1);
        assert.equal(String(saved[0]._id), winner._id);
        assert.equal(saved[0].nombrePersonnes, 1);
        t.diagnostic('16 clients distincts : 1 réponse HTTP 201, 15 réponses HTTP 409, 1 document MongoDB.');
    } finally {
        if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
        await client.close(); await mongo.stop();
    }
});
