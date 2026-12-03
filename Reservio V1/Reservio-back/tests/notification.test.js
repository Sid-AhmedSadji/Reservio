const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const db = require('../Modules/db');

test('notifications : envoi simulé, refus, indisponibilité et consultation', async (t) => {
    const documents = new Map();
    t.mock.method(db, 'getDb', () => ({ collection(name) {
        assert.equal(name, 'notifications');
        return {
            async insertOne(doc) {
                doc._id = new ObjectId();
                documents.set(String(doc._id), { ...doc });
                return { insertedId: doc._id };
            },
            find: () => ({ toArray: async () => [...documents.values()] }),
            findOne: async ({ _id }) => documents.get(String(_id)) || null,
        };
    } }));
    const generalAuth = require('../Modules/Auth/authMiddleware');
    t.mock.method(generalAuth, 'requireUser', (req, res, next) => { req.utilisateur = { _id: new ObjectId(), role: 'admin', actif: true }; next(); });
    const { app } = require('../server');
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
        const request = (body, path = '') => fetch(
            `http://127.0.0.1:${server.address().port}/API/V1/notification${path}`, {
                method: body === undefined ? 'GET' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            }
        );
        const input = { destinataire: 'client@example.com', sujet: 'Réservation', message: 'Confirmation simulée' };
        const response = await request({ ...input, statut: 'faux', reference: 'faux' });
        assert.equal(response.status, 201);
        const notification = await response.json();
        assert.equal(notification.statut, 'envoye');
        assert.equal(notification.prestataire, 'email_simule');
        assert.match(notification.reference, /^sim_/);
        assert.equal(notification.message, input.message);
        assert.equal(response.headers.get('location'), `/API/V1/notification/${notification._id}`);
        assert.deepEqual(await (await request(undefined, `/${notification._id}`)).json(), notification);

        const refused = await request({ ...input, scenario: 'refuse' });
        assert.equal(refused.status, 422);
        const refus = await refused.json();
        assert.equal(refus.statut, 'refuse');
        assert.notEqual(refus.reference, notification.reference);
        assert.equal(documents.get(refus._id).statut, 'refuse');
        assert.equal((await request({ ...input, scenario: 'indisponible' })).status, 503);
        for (const body of [{}, { ...input, destinataire: 'invalide' }, { ...input, sujet: ' ' },
            { ...input, message: 123 }, { ...input, scenario: 'inconnu' }]) {
            assert.equal((await request(body)).status, 400);
        }
        assert.equal((await (await request()).json()).length, 2);
        assert.equal((await request(undefined, '/invalide')).status, 400);
        assert.equal((await request(undefined, `/${new ObjectId()}`)).status, 404);
        assert.equal(documents.size, 2);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
