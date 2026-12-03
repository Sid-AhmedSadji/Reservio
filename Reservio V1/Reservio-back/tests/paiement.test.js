const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const db = require('../Modules/db');

test('paiement simulé : accepté, refusé, indisponible et données invalides', async (t) => {
    const documents = new Map();
    t.mock.method(db, 'getDb', () => ({ collection: () => ({
        async insertOne(doc) {
            doc._id = new ObjectId();
            documents.set(String(doc._id), { ...doc });
            return { insertedId: doc._id };
        },
        async findOneAndUpdate({ _id }, { $set }) {
            const doc = documents.get(String(_id));
            if (!doc) return null;
            Object.assign(doc, $set);
            return doc;
        },
    }) }));
    const generalAuth = require('../Modules/Auth/authMiddleware');
    t.mock.method(generalAuth, 'requireUser', (req, res, next) => { req.utilisateur = { _id: new ObjectId(), role: 'admin', actif: true }; next(); });
    const { app } = require('../server');
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
        const request = (body, path = '', method = 'POST') => fetch(
            `http://127.0.0.1:${server.address().port}/API/V1/paiement${path}`, {
                method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            }
        );
        const accepted = await request({ montant: 2500, statut: 'faux', numeroCarte: 'non-stocke' });
        assert.equal(accepted.status, 201);
        const paiement = await accepted.json();
        assert.equal(paiement.statut, 'accepte');
        assert.equal(paiement.montant, 2500);
        assert.equal(paiement.devise, 'EUR');
        assert.equal(paiement.prestataire, 'stripe_simule');
        assert.match(paiement.reference, /^sim_/);
        assert.equal(paiement.numeroCarte, undefined);
        const updated = await (await request({ montant: 1, statut: 'refuse', description: 'Modifiée' }, `/${paiement._id}`, 'PATCH')).json();
        assert.equal(updated.montant, 2500);
        assert.equal(updated.statut, 'accepte');
        assert.equal(updated.description, 'Modifiée');

        const refused = await request({ montant: 2500, scenario: 'refuse' });
        assert.equal(refused.status, 402);
        const refus = await refused.json();
        assert.equal(refus.statut, 'refuse');
        assert.notEqual(refus.reference, paiement.reference);
        assert.equal(documents.get(refus._id).statut, 'refuse');

        assert.equal((await request({ montant: 2500, scenario: 'indisponible' })).status, 503);
        for (const body of [{}, { montant: -1 }, { montant: 1.5 }, { montant: '2500' },
            { montant: 2500, devise: 'USD' }, { montant: 2500, scenario: 'inconnu' }]) {
            assert.equal((await request(body)).status, 400);
        }
        assert.equal(documents.size, 2);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
