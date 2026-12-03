const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const db = require('../Modules/db');

test('authentification commune, administration, droits et isolation entre usagers', async t => {
    const { createMemoryDatabase } = require('./helpers/memoryDatabase');
    const memory = createMemoryDatabase();
    const docs = memory.docs;
    t.mock.method(db, 'getDb', () => memory.database);
    const originalCode = process.env.ADMIN_SETUP_TOKEN;
    process.env.ADMIN_SETUP_TOKEN = 'installation-test-0123456789-0123456789';
    t.after(() => { if (originalCode === undefined) delete process.env.ADMIN_SETUP_TOKEN; else process.env.ADMIN_SETUP_TOKEN = originalCode; });
    const { app } = require('../server');
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const request = (route, method = 'GET', body, token) => fetch(`http://127.0.0.1:${server.address().port}/API/V1/${route}`, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const credentials = { nom: 'Administrateur', email: 'admin@example.com', motDePasse: 'mot-de-passe-test' };
    try {
        assert.deepEqual(await (await request('auth/installation')).json(), { necessaire: true, configuree: true });
        assert.equal((await request('auth/installation', 'POST', { ...credentials, codeInstallation: 'incorrect' })).status, 403);
        const installed = await request('auth/installation', 'POST', { ...credentials, codeInstallation: process.env.ADMIN_SETUP_TOKEN });
        assert.equal(installed.status, 201);
        const admin = await installed.json();
        assert.equal(admin.utilisateur.role, 'admin');
        assert.equal(admin.utilisateur.passwordHash, undefined);
        assert.equal((await request('auth/installation', 'POST', { ...credentials, email: 'autre@example.com', codeInstallation: process.env.ADMIN_SETUP_TOKEN })).status, 409);
        assert.equal((await (await request('auth/installation')).json()).necessaire, false);
        assert.equal((await request('auth/inscription', 'POST', { ...credentials, role: 'admin' })).status, 403);
        const registered = await request('auth/inscription', 'POST', { nom: 'Alice', email: 'alice@example.com', motDePasse: credentials.motDePasse });
        assert.equal(registered.status, 201);
        const alice = await registered.json();
        assert.equal(alice.utilisateur.role, 'usager');
        assert.equal((await request('auth/inscription', 'POST', { nom: 'Alice bis', email: 'ALICE@example.com', motDePasse: credentials.motDePasse })).status, 409);
        const bob = await (await request('auth/inscription', 'POST', { nom: 'Bob', email: 'bob@example.com', motDePasse: credentials.motDePasse })).json();
        assert.equal((await request('auth/comptes')).status, 401);
        assert.equal((await request('auth/comptes', 'GET', undefined, alice.token)).status, 403);
        assert.equal((await request('auth/comptes', 'POST', { ...credentials, role: 'partenaire' }, alice.token)).status, 403);
        const partnerCreated = await request('auth/comptes', 'POST', { nom: 'Atelier', email: 'atelier@example.com', motDePasse: credentials.motDePasse, role: 'partenaire' }, admin.token);
        assert.equal(partnerCreated.status, 201);
        const partnerAccount = await partnerCreated.json();
        assert.equal(partnerAccount.passwordHash, undefined);
        assert.equal((await request('auth/comptes', 'POST', { ...credentials, email: 'atelier@example.com', role: 'partenaire' }, admin.token)).status, 409);
        const partner = await (await request('auth/connexion', 'POST', { email: 'atelier@example.com', motDePasse: credentials.motDePasse, role: 'admin' })).json();
        assert.equal(partner.utilisateur.role, 'partenaire');
        assert.equal((await request('auth/comptes', 'GET', undefined, partner.token)).status, 403);
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, admin.token)).status, 403);
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, alice.token)).status, 400);
        const catalogue = await (await request('catalogue', 'POST', { titre: 'Atelier', prix: 25, partenaireId: partner.utilisateur._id }, admin.token)).json();
        const slot = await (await request(`catalogue/${catalogue._id}/creneaux`, 'POST', { debut: new Date(Date.now()+3600000).toISOString(), fin: new Date(Date.now()+7200000).toISOString() }, partner.token)).json();
        const slot2 = await (await request(`catalogue/${catalogue._id}/creneaux`, 'POST', { debut: new Date(Date.now()+10800000).toISOString(), fin: new Date(Date.now()+14400000).toISOString() }, partner.token)).json();
        const slot3 = await (await request(`catalogue/${catalogue._id}/creneaux`, 'POST', { debut: new Date(Date.now()+18000000).toISOString(), fin: new Date(Date.now()+21600000).toISOString() }, partner.token)).json();
        assert.equal((await request('reservation', 'POST', { catalogueId: String(new ObjectId()) }, alice.token)).status, 400);
        assert.equal((await request('reservation', 'POST', { catalogueId: 'invalide' }, alice.token)).status, 400);
        assert.equal((await request('reservation', 'POST', { catalogueId: catalogue._id }, undefined)).status, 401);
        assert.equal((await request('reservation', 'POST', { catalogueId: catalogue._id, creneauId: slot._id, status: 'confirmee' }, alice.token)).status, 400);
        const booked = await request('reservation', 'POST', {
            catalogueId: catalogue._id, creneauId: slot._id, numeroTelephone: '0612345678',
            usagerId: bob.utilisateur._id, partenaireId: partner.utilisateur._id,
            expiresAt: '2099-01-01', paidAt: '2026-01-01',
        }, alice.token);
        assert.equal(booked.status, 201);
        const self = await booked.json();
        assert.equal(self.usagerId, alice.utilisateur._id);
        assert.equal(self.catalogueId, catalogue._id);
        assert.equal(self.nom, 'Alice');
        assert.equal(self.status, 'en_attente');
        assert.equal(self.partenaireId, partner.utilisateur._id);
        assert.equal(self.paidAt, undefined);
        assert.equal(new Date(self.expiresAt) - new Date(self.createdAt), 15 * 60 * 1000);
        assert.equal((await request(`reservation/${self._id}`, 'GET', undefined, bob.token)).status, 404);
        assert.equal((await request(`reservation/${self._id}`, 'PATCH', { status: 'confirmee' }, alice.token)).status, 403);
        const own = await (await request('reservation', 'POST', { nom: 'Alice', usagerId: alice.utilisateur._id, catalogueId: catalogue._id, creneauId: slot2._id }, partner.token)).json();
        const other = await (await request('reservation', 'POST', { nom: 'Bob', usagerId: bob.utilisateur._id, catalogueId: catalogue._id, creneauId: slot3._id }, partner.token)).json();
        assert.equal(own.usagerId, alice.utilisateur._id);
        assert.equal((await request(`reservation/${own._id}`, 'PATCH', { status: 'confirmee' }, admin.token)).status, 403);
        assert.equal((await request(`reservation/${own._id}`, 'PATCH', { status: 'confirmee' }, alice.token)).status, 403);
        assert.equal((await request(`reservation/${own._id}`, 'PATCH', { status: 'confirmee' }, partner.token)).status, 200);
        assert.deepEqual((await (await request('reservation', 'GET', undefined, alice.token)).json()).map(row => row._id), [self._id, own._id]);
        assert.equal((await request(`reservation/${other._id}`, 'GET', undefined, alice.token)).status, 404);
        assert.equal((await request(`reservation/${other._id}`, 'DELETE', undefined, alice.token)).status, 403);
        assert.equal((await request('paiement', 'POST', { montant: 2500, reservationId: other._id }, alice.token)).status, 404);
        assert.equal((await request('paiement', 'POST', { montant: 2500 }, alice.token)).status, 400);
        const payment = await request('paiement', 'POST', { montant: 2500, reservationId: own._id, usagerId: bob.utilisateur._id }, alice.token);
        assert.equal(payment.status, 201);
        const paid = await payment.json();
        assert.equal(paid.usagerId, alice.utilisateur._id);
        assert.equal((await (await request('paiement', 'GET', undefined, bob.token)).json()).length, 0);
        assert.equal((await request(`paiement/${paid._id}`, 'GET', undefined, bob.token)).status, 404);
        assert.equal(docs('reservations').find(row => String(row._id) === own._id).expiresAt, undefined);
        const accounts = await (await request('auth/comptes', 'GET', undefined, admin.token)).json();
        assert.ok(accounts.every(account => account.passwordHash === undefined));
        assert.equal((await request(`auth/comptes/${admin.utilisateur._id}`, 'PATCH', { actif: false }, admin.token)).status, 404);
        assert.equal((await request(`auth/comptes/${partnerAccount._id}`, 'PATCH', { actif: false, role: 'admin' }, admin.token)).status, 403);
        assert.equal((await request(`auth/comptes/${partnerAccount._id}`, 'PATCH', { actif: false }, admin.token)).status, 200);
        assert.equal((await request('reservation', 'POST', { nom: 'Client' }, partner.token)).status, 401);
        assert.equal(docs('partenaires').find(account => String(account._id) === partnerAccount._id).role, 'partenaire');
        assert.equal((await request('auth/session', 'GET', undefined, alice.token)).status, 200);
        assert.equal((await request('auth/deconnexion', 'POST', undefined, alice.token)).status, 204);
        assert.equal((await request('reservation', 'GET', undefined, alice.token)).status, 401);
        const adminLogin = await (await request('auth/connexion', 'POST', credentials)).json();
        assert.equal(adminLogin.utilisateur.role, 'admin');
        const userLogin = await (await request('auth/connexion', 'POST', { email: 'bob@example.com', motDePasse: credentials.motDePasse })).json();
        assert.equal(userLogin.utilisateur.role, 'usager');
    } finally { await new Promise(resolve => server.close(resolve)); }
});
