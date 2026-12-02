const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const { catalogueData } = require('../Modules/Catalogue/catalogueModel');
const { reservationData } = require('../Modules/Reservation/reservationModel');
const { rechercheData } = require('../Modules/Recherche/rechercheModel');
const { paiementData, paiementRequest } = require('../Modules/Paiement/paiementModel');
const { notificationRequest } = require('../Modules/Notification/notificationModel');

test('modèles : champs autorisés, dates et identifiants protégés', () => {
    assert.deepEqual(catalogueData({ titre: 'Salle', prix: 25, _id: 'fourni', inconnu: 'ignore' }), { titre: 'Salle', prix: 25 });
    assert.deepEqual(catalogueData({}), {});
    assert.deepEqual(catalogueData({ prix: 30 }), { prix: 30 });
    const id = new ObjectId();
    const reservation = reservationData({ nom: 'Client', catalogueId: String(id), id: 'ancien', _id: 'fourni' });
    assert.ok(reservation.catalogueId instanceof ObjectId);
    assert.ok(reservation.catalogueId.equals(id));
    assert.equal(reservation.id, undefined);
    assert.equal(reservation._id, undefined);
    for (const catalogueId of ['invalide', '', null, 12]) {
        assert.throws(() => reservationData({ nom: 'Client', catalogueId }), { status: 400 });
    }
    assert.ok(rechercheData({ date: '2026-12-02' }).date instanceof Date);
    for (const date of ['hier', 123, null]) {
        assert.throws(() => rechercheData({ date }), { status: 400 });
    }
    assert.equal(paiementRequest({ somme: 2500 }).montant, 2500);
    assert.throws(() => paiementRequest({ somme: 2500, montant: 1000 }), { status: 400 });
    assert.deepEqual(paiementData({ montant: 1, somme: 1, statut: 'faux', reservationId: String(id) }, { partial: true }), {});
    assert.throws(() => notificationRequest({ destinataire: 'client@example.com', sujet: 'Test', message: 'Test', reservationId: 'invalide' }), { status: 400 });
});

test('HTTP : liens catalogue → réservation → paiement/notification en ObjectId', async (t) => {
    const db = require('../Modules/db');
    const collections = new Map();
    t.mock.method(db, 'getDb', () => ({ collection(name) {
        if (!collections.has(name)) collections.set(name, new Map());
        const docs = collections.get(name);
        return {
            async insertOne(doc) {
                // Vérifier que le contrôleur utilise bien insertedId, sans mutation du document.
                const insertedId = new ObjectId();
                docs.set(String(insertedId), { ...doc, _id: insertedId });
                return { insertedId };
            },
            async findOne({ _id }) { return docs.get(String(_id)) || null; },
            async findOneAndUpdate({ _id }, { $set, $unset }) {
                const doc = docs.get(String(_id));
                if (!doc) return null;
                Object.assign(doc, $set);
                for (const key of Object.keys($unset || {})) delete doc[key];
                return doc;
            },
        };
    } }));
    const paiementService = require('../Modules/Paiement/paiementService');
    const notificationService = require('../Modules/Notification/notificationService');
    const payer = t.mock.method(paiementService, 'creerPaiement');
    const notifier = t.mock.method(notificationService, 'envoyerNotification');
    const auth = require('../Modules/Partenaire/partenaireAuth');
    t.mock.method(auth, 'requirePartner', (req, res, next) => { req.partenaire = { _id: new ObjectId() }; next(); });
    const generalAuth = require('../Modules/Auth/authMiddleware');
    t.mock.method(generalAuth, 'requireUser', (req, res, next) => { req.utilisateur = { _id: new ObjectId(), role: 'partenaire', actif: true }; next(); });
    const { app } = require('../server');
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
        const request = (route, body, method = 'POST') => fetch(
            `http://127.0.0.1:${server.address().port}/API/V1/${route}`, {
                method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            }
        );
        const created = await request('catalogue', { titre: 'Salle', prix: 25 });
        assert.equal(created.status, 201);
        const catalogue = await created.json();
        assert.match(catalogue._id, /^[a-f0-9]{24}$/);
        const reserved = await request('reservation', { nom: 'Client', catalogueId: catalogue._id });
        assert.equal(reserved.status, 201);
        const reservation = await reserved.json();
        assert.equal(reservation.catalogueId, catalogue._id);
        assert.ok(collections.get('reservations').get(reservation._id).catalogueId instanceof ObjectId);
        assert.equal((await request('reservation', { nom: 'Client', catalogueId: String(new ObjectId()) })).status, 400);
        assert.equal((await request(`reservation/${reservation._id}`, { catalogueId: 'invalide' }, 'PATCH')).status, 400);
        assert.equal((await request(`reservation/${reservation._id}`, { catalogueId: String(new ObjectId()) }, 'PATCH')).status, 400);

        const paid = await request('paiement', { montant: 2500, reservationId: reservation._id });
        assert.equal(paid.status, 201);
        const paiement = await paid.json();
        assert.equal(paiement.reservationId, reservation._id);
        assert.ok(collections.get('paiements').get(paiement._id).reservationId instanceof ObjectId);
        assert.equal((await request('paiement', { montant: 2500, reservationId: String(new ObjectId()) })).status, 400);
        assert.equal(payer.mock.callCount(), 1);
        assert.equal(collections.get('reservations').get(reservation._id).expiresAt, undefined);
        assert.ok(collections.get('reservations').get(reservation._id).paidAt instanceof Date);
        const pending = await (await request('reservation', { nom: 'Sans paiement' })).json();
        const pendingDoc = collections.get('reservations').get(pending._id);
        const originalDeadline = pendingDoc.expiresAt;
        assert.equal((await request('paiement', { montant: 2500, reservationId: pending._id, scenario: 'refuse' })).status, 402);
        assert.equal(pendingDoc.expiresAt, originalDeadline);
        assert.equal((await request('paiement', { montant: 2500, reservationId: pending._id, scenario: 'indisponible' })).status, 503);
        assert.equal(pendingDoc.expiresAt, originalDeadline);
        pendingDoc.expiresAt = new Date(Date.now() - 1);
        const calls = payer.mock.callCount();
        assert.equal((await request('paiement', { montant: 2500, reservationId: pending._id })).status, 410);
        assert.equal(payer.mock.callCount(), calls);

        const patched = await request(`paiement/${paiement._id}`, { reservationId: String(new ObjectId()), montant: 1, somme: 1 }, 'PATCH');
        const unchanged = await patched.json();
        assert.equal(unchanged.reservationId, reservation._id);
        assert.equal(unchanged.montant, 2500);
        assert.equal(unchanged.somme, undefined);

        const input = { destinataire: 'client@example.com', sujet: 'Réservation', message: 'Confirmée', reservationId: reservation._id };
        const sent = await request('notification', input);
        assert.equal(sent.status, 201);
        const notification = await sent.json();
        assert.equal(notification.reservationId, reservation._id);
        assert.ok(collections.get('notifications').get(notification._id).reservationId instanceof ObjectId);
        assert.equal((await request('notification', { ...input, reservationId: String(new ObjectId()) })).status, 400);
        assert.equal(notifier.mock.callCount(), 1);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
