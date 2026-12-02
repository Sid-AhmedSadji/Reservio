const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const db = require('../Modules/db');
const { hashPassword, verifyPassword, tokenHash, credentials } = require('../Modules/Partenaire/partenaireModel');

test('mots de passe salés et validation des identifiants', async () => {
    const first = await hashPassword('mot-de-passe-test');
    const second = await hashPassword('mot-de-passe-test');
    assert.notEqual(first, second);
    assert.equal(await verifyPassword('mot-de-passe-test', first), true);
    assert.equal(await verifyPassword('mauvais', first), false);
    assert.equal(await verifyPassword('mauvais', undefined), false);
    assert.equal(credentials({ email: ' PARTENAIRE@example.com ', motDePasse: 'secret' }).email, 'partenaire@example.com');
    assert.throws(() => credentials({ email: { $ne: null }, motDePasse: 'secret' }), { status: 400 });
});

test('HTTP : authentification partenaire et protection du changement de statut', async t => {
    const collections = new Map();
    const docs = name => { if (!collections.has(name)) collections.set(name, []); return collections.get(name); };
    function matches(doc, filter) {
        return Object.entries(filter).every(([key, value]) => {
            if (key === '$or') return value.some(item => matches(doc, item));
            if (value && Object.hasOwn(value, '$gt')) return doc[key] > value.$gt;
            if (value && Object.hasOwn(value, '$exists')) return (doc[key] !== undefined) === value.$exists;
            return String(doc[key]) === String(value);
        });
    }
    t.mock.method(db, 'getDb', () => ({ collection(name) { return {
        async insertOne(doc) { const _id = doc._id || new ObjectId(); docs(name).push({ ...doc, _id }); return { insertedId: _id }; },
        async findOne(filter) { return docs(name).find(doc => matches(doc, filter)) || null; },
        find() { return { toArray: async () => docs(name) }; },
        async findOneAndUpdate(filter, update) {
            const doc = docs(name).find(item => matches(item, filter));
            if (!doc) return null;
            Object.assign(doc, update.$set);
            for (const key of Object.keys(update.$unset || {})) delete doc[key];
            return doc;
        },
        async deleteOne(filter) { const index = docs(name).findIndex(doc => matches(doc, filter)); if (index < 0) return { deletedCount: 0 }; docs(name).splice(index, 1); return { deletedCount: 1 }; },
    }; } }));
    const partner = { _id: new ObjectId(), nom: 'Atelier', email: 'atelier@example.com', passwordHash: await hashPassword('mot-de-passe-test'), role: 'partenaire', actif: true };
    docs('partenaires').push(partner);
    const { app } = require('../server');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const request = (route, method = 'GET', body, token, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}/API/V1/${route}`, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    try {
        assert.equal((await request('reservation', 'POST', { nom: 'Visiteur', role: 'partenaire', partenaireId: String(partner._id) }, undefined, { 'X-Role': 'partenaire' })).status, 401);
        assert.equal(docs('reservations').length, 0);
        assert.equal((await request('partenaire', 'POST', { role: 'partenaire' })).status, 404);
        assert.equal((await request('partenaire/connexion', 'POST', { email: partner.email, motDePasse: 'incorrect' })).status, 401);
        assert.equal((await request('partenaire/connexion', 'POST', { email: 'absent@example.com', motDePasse: 'incorrect' })).status, 401);
        const login = await request('partenaire/connexion', 'POST', { email: partner.email, motDePasse: 'mot-de-passe-test' });
        assert.equal(login.status, 200);
        const session = await login.json();
        assert.equal(session.partenaire.passwordHash, undefined);
        assert.equal(docs('sessionsPartenaires')[0].tokenHash, tokenHash(session.token));
        assert.equal(docs('sessionsPartenaires')[0].token, undefined);
        assert.equal((await request('partenaire/session', 'GET', undefined, session.token)).status, 200);
        const created = await request('reservation', 'POST', { nom: 'Client', partenaireId: String(new ObjectId()) }, session.token);
        assert.equal(created.status, 201);
        const reservation = await created.json();
        assert.equal(reservation.partenaireId, String(partner._id));
        assert.equal(reservation.status, 'en_attente');
        assert.ok(reservation.expiresAt);
        const route = `reservation/${reservation._id}`;
        for (const status of ['confirmee', null, { $ne: null }]) assert.equal((await request(route, 'PATCH', { status })).status, 401);
        assert.equal(docs('reservations')[0].status, 'en_attente');
        assert.equal((await request(route, 'PATCH', { status: 'confirmee' }, 'f'.repeat(64))).status, 401);
        assert.equal((await request(route, 'PATCH', { status: 'invalide' }, session.token)).status, 400);
        assert.equal((await request(route, 'PATCH', { status: 'confirmee' }, session.token)).status, 200);
        assert.equal(docs('reservations')[0].status, 'confirmee');
        assert.equal(docs('reservations')[0].expiresAt.toISOString(), reservation.expiresAt);
        assert.equal((await request(route, 'PATCH', { description: 'Note publique', partenaireId: String(new ObjectId()), role: 'partenaire' }, session.token)).status, 200);
        assert.equal(String(docs('reservations')[0].partenaireId), String(partner._id));
        partner.actif = false;
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, session.token)).status, 403);
        partner.actif = true; partner.role = 'client';
        assert.equal((await request(route, 'PATCH', { status: 'annulee' }, session.token)).status, 403);
        partner.role = 'partenaire';
        const storedSession = docs('sessionsPartenaires')[0];
        const expiresAt = storedSession.expiresAt;
        storedSession.expiresAt = new Date(Date.now() - 1);
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, session.token)).status, 401);
        storedSession.expiresAt = expiresAt;
        assert.equal((await request('partenaire/deconnexion', 'POST', undefined, session.token)).status, 204);
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, session.token)).status, 401);
        assert.equal((await request('reservation')).status, 401);
        for (let i = 0; i < 7; i++) await request('partenaire/connexion', 'POST', {});
        assert.equal((await request('partenaire/connexion', 'POST', {})).status, 429);
    } finally { await new Promise(resolve => server.close(resolve)); }
});
