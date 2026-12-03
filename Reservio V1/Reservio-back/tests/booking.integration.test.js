const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { MongoClient, ObjectId } = require('mongodb');
const { MongoMemoryServer } = require('mongodb-memory-server');
const db = require('../Modules/db');
const { initializePartners, tokenHash } = require('../Modules/Partenaire/partenaireModel');
const { initializeExpiration } = require('../Modules/Reservation/reservationExpiration');
const { initializeBookings } = require('../Modules/Reservation/bookingService');

test('MongoDB réel isolé : concurrence, planning, expiration et cloisonnement des partenaires', { timeout: 180000 }, async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    let server;
    try {
        await client.connect(); const database = client.db('booking_test');
        t.mock.method(db, 'getDb', () => database);
        await initializePartners(database); await initializeExpiration(database); await initializeBookings(database);
        const users = {};
        for (const [key, role] of [['admin', 'admin'], ['admin2', 'admin'], ['a', 'partenaire'], ['b', 'partenaire'], ['alice', 'usager'], ['bob', 'usager']]) {
            const user = { _id: new ObjectId(), nom: key, email: `${key}@example.com`, role, actif: true };
            await database.collection('partenaires').insertOne(user);
            const token = randomBytes(32).toString('hex');
            await database.collection('sessionsPartenaires').insertOne({ partenaireId: user._id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 3600000) });
            users[key] = { ...user, token };
        }
        const { app } = require('../server'); server = app.listen(0);
        await new Promise(resolve => server.once('listening', resolve));
        const request = async (route, actor = 'a', method = 'GET', body) => {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/API/V1/${route}`, { method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${users[actor].token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
            return { status: response.status, data: response.status === 204 ? null : await response.json() };
        };
        const create = await request('catalogue', 'a', 'POST', { titre: 'Atelier A', prix: 25 });
        assert.equal(create.status, 201); const catalogue = create.data;
        assert.equal(catalogue.partenaireId, String(users.a._id));
        assert.equal((await request('catalogue', 'a', 'POST', { titre: 'Fraude', partenaireId: String(users.b._id) })).status, 403);
        assert.equal((await request(`catalogue/${catalogue._id}`, 'b', 'PATCH', { prix: 1 })).status, 404);
        assert.equal((await request(`catalogue/${catalogue._id}`, 'b', 'DELETE')).status, 404);
        assert.equal((await request(`catalogue/${catalogue._id}`, 'a', 'PATCH', { partenaireId: String(users.b._id) })).status, 403);
        assert.equal((await request(`auth/comptes/${users.b._id}`, 'a', 'PATCH', { role: 'admin', actif: true })).status, 403);
        assert.equal((await request(`auth/comptes/${users.admin2._id}`, 'admin', 'PATCH', { role: 'usager', actif: false })).status, 403);
        assert.equal((await request(`auth/comptes/${users.admin2._id}`, 'admin', 'PATCH', { actif: false })).status, 404);
        assert.equal((await database.collection('partenaires').findOne({ _id: users.admin2._id })).actif, true);
        const base = Date.now() + 86400000;
        const range = (start, end) => ({ debut: new Date(base + start * 3600000).toISOString(), fin: new Date(base + end * 3600000).toISOString() });
        assert.equal((await request(`catalogue/${catalogue._id}/creneaux`, 'b', 'POST', range(0, 1))).status, 404);
        assert.equal((await request(`catalogue/${catalogue._id}/creneaux`, 'a', 'POST', range(2, 1))).status, 400);
        const slots = await Promise.all([0, 1].map(() => request(`catalogue/${catalogue._id}/creneaux`, 'a', 'POST', range(0, 1))));
        assert.deepEqual(slots.map(result => result.status).sort(), [201, 409]);
        const slot = slots.find(result => result.status === 201).data;
        assert.equal((await request(`catalogue/${catalogue._id}/creneaux`, 'a', 'POST', range(0.5, 1.5))).status, 409);
        const secondSlot = (await request(`catalogue/${catalogue._id}/creneaux`, 'a', 'POST', range(1, 2))).data;
        assert.ok(secondSlot._id, 'Les créneaux adjacents sont permis.');
        assert.equal((await request(`catalogue/${catalogue._id}`, 'a', 'PATCH', { creneaux: [] })).status, 400);
        const body = { catalogueId: catalogue._id, creneauId: slot._id, nom: 'Une personne', nombrePersonnes: 1 };
        assert.equal((await request('reservation', 'alice', 'POST', { ...body, nombrePersonnes: 2 })).status, 400);
        assert.equal((await request('reservation', 'b', 'POST', body)).status, 403);
        const raced = await Promise.all(Array.from({ length: 16 }, (_, i) => request('reservation', i % 2 ? 'alice' : 'bob', 'POST', body)));
        assert.equal(raced.filter(result => result.status === 201).length, 1);
        assert.equal(raced.filter(result => result.status === 409).length, 15);
        const winner = raced.find(result => result.status === 201).data;
        assert.equal(await database.collection('reservations').countDocuments({ bookingKey: winner.bookingKey }), 1);
        assert.equal(winner.nombrePersonnes, 1);
        assert.equal(winner.partenaireId, String(users.a._id));
        const planning = await request(`catalogue/${catalogue._id}/planning`, null);
        assert.equal(planning.data.creneaux.find(item => item._id === slot._id).etat, 'reserve');
        assert.equal(JSON.stringify(planning.data).includes('usagerId'), false);
        assert.equal(JSON.stringify(planning.data).includes('nom'), false);
        assert.equal((await request(`reservation/${winner._id}`, 'b')).status, 404);
        assert.equal((await request(`reservation/${winner._id}`, 'b', 'PATCH', { status: 'annulee' })).status, 404);
        assert.equal((await request(`reservation/${winner._id}`, 'b', 'DELETE')).status, 404);
        assert.equal((await request('reservation', 'b')).data.length, 0);
        assert.equal((await request('paiement', 'b', 'POST', { reservationId: winner._id, montant: 2500 })).status, 404);
        assert.equal((await request('notification', 'b', 'POST', { reservationId: winner._id, destinataire: 'client@example.com', sujet: 'Test', message: 'Test' })).status, 404);
        assert.equal((await request(`reservation/${winner._id}`, 'a', 'PATCH', { status: 'annulee' })).status, 200);
        assert.equal((await request(`reservation/${winner._id}`, 'a', 'PATCH', { status: 'confirmee' })).status, 409);
        assert.equal((await request('paiement', 'a', 'POST', { reservationId: winner._id, montant: 2500 })).status, 409);
        const next = await request('reservation', 'alice', 'POST', body); assert.equal(next.status, 201);
        // Échéance déjà passée, sans attendre la suppression périodique TTL.
        await database.collection('reservations').updateOne({ _id: new ObjectId(next.data._id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        const raceAfterExpiry = await Promise.all(['alice', 'bob'].map(actor => request('reservation', actor, 'POST', body)));
        assert.deepEqual(raceAfterExpiry.map(result => result.status).sort(), [201, 409]);
        const paidReservation = raceAfterExpiry.find(result => result.status === 201).data;
        assert.equal((await request('paiement', 'a', 'POST', { reservationId: paidReservation._id, montant: 1 })).status, 400);
        const payment = await request('paiement', 'a', 'POST', { reservationId: paidReservation._id, montant: 2500 });
        assert.equal(payment.status, 201);
        assert.equal((await database.collection('reservations').findOne({ _id: new ObjectId(paidReservation._id) })).expiresAt, undefined);
        assert.equal((await request('reservation', 'bob', 'POST', body)).status, 409);
        assert.equal((await request('paiement', 'a', 'POST', { reservationId: paidReservation._id, montant: 2500 })).status, 409);
        assert.equal((await request(`paiement/${payment.data._id}`, 'b', 'PATCH', { titre: 'Fraude' })).status, 404);
        assert.equal((await request(`paiement/${payment.data._id}`, 'b', 'DELETE')).status, 404);
        assert.equal((await request('paiement', 'b')).data.length, 0);
        assert.equal((await request('reservation', 'bob', 'POST', { ...body, creneauId: secondSlot._id })).status, 201);
        const legacyId = new ObjectId(); await database.collection('catalogues').insertOne({ _id: legacyId, titre: 'Ancien', prix: 10 });
        assert.equal((await request(`catalogue/${legacyId}`, 'a', 'PATCH', { prix: 1 })).status, 404);
        assert.equal((await request(`catalogue/${legacyId}`, 'admin', 'PATCH', { partenaireId: String(users.a._id) })).status, 200);
        assert.equal((await request(`catalogue/${catalogue._id}`, 'a', 'DELETE')).status, 204);
        assert.equal((await request(`catalogue/${catalogue._id}`, null)).status, 404);
        assert.ok(await database.collection('reservations').findOne({ _id: new ObjectId(paidReservation._id) }));
    } finally {
        if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
        await client.close(); await mongo.stop();
    }
});
