const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { createServer: tcpServer } = require('node:net');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { MongoClient, ObjectId, BSON } = require('mongodb');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { tokenHash } = require('../services/identity/Modules/Partenaire/partenaireModel');

async function eventually(check, timeout = 20000) {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
        try { const result = await check(); if (result) return result; } catch (error) { last = error; }
        await delay(100);
    }
    throw last || new Error('Délai de vérification dépassé.');
}
async function freePort() {
    const server = tcpServer(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const port = server.address().port; await new Promise(resolve => server.close(resolve)); return port;
}

test('V2 : six processus HTTP et cinq bases MongoDB isolées', { timeout: 180000 }, async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    const services = ['identity', 'catalogue', 'reservations', 'payments', 'notifications', 'gateway'];
    const ports = Object.fromEntries(await Promise.all(services.map(async name => [name, await freePort()])));
    const processes = new Map();
    const logs = [];
    const prefix = 'test_' + randomBytes(6).toString('hex');
    const secret = randomBytes(32).toString('hex');
    const database = name => client.db(`${prefix}_${name}`);
    let dropNextConfirmation = false, reservationsUnavailable = false;
    const proxy = createServer(async (req, res) => {
        if (reservationsUnavailable) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"message":"Panne simulée"}'); }
        const dropResponse = dropNextConfirmation && req.url.endsWith('/confirm');
        if (dropResponse) { dropNextConfirmation = false; reservationsUnavailable = true; }
        try {
            const response = await fetch(`http://127.0.0.1:${ports.reservations}${req.url}`, {
                method: req.method, headers: { 'Content-Type': 'application/json', 'X-Internal-Token': secret },
                ...(!['GET', 'HEAD'].includes(req.method) ? { body: req, duplex: 'half' } : {}),
            });
            const body = await response.text();
            if (dropResponse) return res.destroy();
            res.writeHead(response.status, { 'Content-Type': 'application/json' }); res.end(body);
        } catch { res.writeHead(503); res.end(); }
    });
    proxy.listen(0, '127.0.0.1'); await once(proxy, 'listening');
    const env = { ...process.env, INTERNAL_API_TOKEN: secret, ADMIN_SETUP_TOKEN: secret, MONGODB_URI: mongo.getUri(),
        HOST: '127.0.0.1', REDIS_URL: '', SMTP_HOST: '', SMTP_FROM: '', WORKER_INTERVAL_MS: '100', RPC_TIMEOUT_MS: '1000' };
    for (const name of services.filter(name => name !== 'gateway')) env[`${name.toUpperCase()}_URL`] = `http://127.0.0.1:${ports[name]}`;

    async function start(name) {
        const child = spawn(process.execPath, [`services/${name}/server.js`], {
            cwd: path.join(__dirname, '..'), windowsHide: true,
            env: { ...env, PORT: String(ports[name]), MONGODB_DB_NAME: `${prefix}_${name}`,
                ...(name === 'payments' ? { RESERVATIONS_URL: `http://127.0.0.1:${proxy.address().port}` } : {}) },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        processes.set(name, child);
        for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { logs.push(`${name}: ${data}`); if (logs.length > 200) logs.shift(); });
        await eventually(async () => {
            if (child.exitCode !== null) throw new Error(logs.join(''));
            return (await fetch(`http://127.0.0.1:${ports[name]}/health`)).ok;
        });
    }
    async function stop(name) {
        const child = processes.get(name);
        if (child && child.exitCode === null && child.signalCode === null) {
            const ended = once(child, 'exit'); child.kill(); await ended;
        }
        processes.delete(name);
    }
    t.after(async () => {
        await Promise.all([...processes.keys()].map(stop));
        proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve));
        await client.close(); await mongo.stop();
    });
    await client.connect();
    try { await Promise.all(services.map(start)); } catch (error) { throw new Error(`${error.message}\n${logs.join('')}`); }
    const users = {};
    for (const [name, role] of [['admin', 'admin'], ['partner', 'partenaire'], ['other', 'partenaire'], ['alice', 'usager'], ['bob', 'usager']]) {
        const user = { _id: new ObjectId(), nom: name, email: `${name}@example.com`, role, actif: true };
        const token = randomBytes(32).toString('hex');
        await database('identity').collection('partenaires').insertOne(user);
        await database('identity').collection('sessionsPartenaires').insertOne({ partenaireId: user._id, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 3600000) });
        users[name] = { ...user, token };
    }
    const request = async (route, actor = 'partner', method = 'GET', body, headers = {}) => {
        const response = await fetch(`http://127.0.0.1:${ports.gateway}/API/V1/${route}`, {
            method, headers: { 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${users[actor].token}` } : {}), ...headers },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: response.status, data: response.status === 204 ? null : await response.json() };
    };
    const expect = (response, status) => { assert.equal(response.status, status, JSON.stringify(response.data)); return response.data; };
    let offer, slot;
    let sequence = 0;
    async function newBooking() {
        sequence++;
        const debut = new Date(Date.now() + (48 + sequence * 2) * 3600000);
        const creneau = expect(await request(`catalogue/${offer._id}/creneaux`, 'partner', 'POST', { debut: debut.toISOString(), fin: new Date(+debut + 3600000).toISOString() }), 201);
        return expect(await request('reservation', 'alice', 'POST', { catalogueId: offer._id, creneauId: creneau._id }), 201);
    }

    await t.test('contrats frontend, session et API internes protégées', async () => {
        expect(await request('auth/session', 'alice'), 200);
        expect(await request('reservation', null), 401);
        expect(await request('catalogue', null), 200);
        assert.equal((await fetch(`http://127.0.0.1:${ports.identity}/internal/accounts/${users.alice._id}`)).status, 401);
        assert.equal((await fetch(`http://127.0.0.1:${ports.gateway}/internal/session`, { headers: { 'X-Internal-Token': secret } })).status, 404);
        const registered = expect(await request('auth/inscription', null, 'POST', { nom: 'Nouveau', email: 'new@example.com', motDePasse: 'UnMotDePasse123!' }), 201);
        assert.equal(registered.utilisateur.role, 'usager'); assert.equal(registered.utilisateur.passwordHash, undefined);
        expect(await request('auth/connexion', null, 'POST', { email: 'new@example.com', motDePasse: 'UnMotDePasse123!' }), 200);
        offer = expect(await request('catalogue', 'admin', 'POST', { titre: 'Atelier V2', prix: 25, partenaireId: String(users.partner._id), zone: 'Paris' }), 201);
        const debut = new Date(Date.now() + 86400000);
        slot = expect(await request(`catalogue/${offer._id}/creneaux`, 'partner', 'POST', { debut: debut.toISOString(), fin: new Date(+debut + 3600000).toISOString() }), 201);
        expect(await request(`catalogue/${offer._id}`, 'other', 'PATCH', { prix: 1 }), 404);
        assert.equal(expect(await request('catalogue?q=Atelier&zone=Paris', null), 200).length, 1);
    });

    await t.test('une seule réservation parmi 12 demandes concurrentes', async () => {
        const body = { catalogueId: offer._id, creneauId: slot._id };
        const results = await Promise.all(Array.from({ length: 12 }, () => request('reservation', 'alice', 'POST', body)));
        assert.equal(results.filter(r => r.status === 201).length, 1, JSON.stringify(results));
        assert.equal(results.filter(r => r.status === 409).length, 11);
        const booking = results.find(r => r.status === 201).data;
        assert.equal(new Date(booking.expiresAt) - new Date(booking.createdAt), 900000);
        expect(await request(`reservation/${booking._id}`, 'bob'), 404);
        expect(await request('paiement', 'other', 'POST', { reservationId: booking._id, montant: 2500 }), 404);
        const planning = expect(await request(`catalogue/${offer._id}/planning`, null), 200);
        assert.equal(planning.creneaux[0].disponible, false);
        assert.equal(JSON.stringify(planning).includes('usagerId'), false);
    });

    await t.test('expiration vérifiée sans attendre le nettoyage TTL', async () => {
        const booking = await newBooking();
        await database('reservations').collection('reservations').updateOne({ _id: new ObjectId(booking._id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        expect(await request('paiement', 'alice', 'POST', { reservationId: booking._id, montant: 2500 }), 410);
        expect(await request('reservation', 'bob', 'POST', { catalogueId: offer._id, creneauId: booking.creneauId }), 201);
        assert.ok((await database('reservations').collection('reservations').indexes()).some(index => index.expireAfterSeconds === 0));
    });

    await t.test('paiement répété : une preuve, une confirmation et deux e-mails', async () => {
        const booking = await newBooking();
        const body = { reservationId: booking._id, montant: 2500 };
        expect(await request('paiement', 'alice', 'POST', { ...body, montant: 1 }), 400);
        expect(await request('paiement', 'alice', 'POST', { ...body, scenario: 'refuse' }), 402);
        const results = await Promise.all(Array.from({ length: 5 }, () => request('paiement', 'alice', 'POST', body)));
        for (const result of results) expect(result, 201);
        assert.equal(new Set(results.map(r => r.data._id)).size, 1);
        const payment = results[0].data;
        const paid = expect(await request(`reservation/${booking._id}`, 'alice'), 200);
        assert.equal(paid.expiresAt, undefined); assert.equal(paid.status, 'confirmee');
        const query = { reservationId: new ObjectId(booking._id), automatique: true };
        await eventually(async () => await database('notifications').collection('notifications').countDocuments(query) === 2);
        expect(await request('paiement', 'alice', 'POST', body), 201);
        assert.equal(await database('notifications').collection('notifications').countDocuments(query), 2);
        expect(await request(`paiement/${payment._id}`, 'bob'), 404);
        expect(await request(`paiement/${payment._id}`, 'other', 'DELETE'), 404);
        expect(await request(`paiement/${payment._id}`, 'partner', 'DELETE'), 204);
        assert.equal(expect(await request('paiement', 'alice', 'POST', body), 201)._id, payment._id);
    });

    await t.test('réponse perdue puis redémarrage du service Paiements', async () => {
        const booking = await newBooking();
        dropNextConfirmation = true;
        const body = { reservationId: booking._id, montant: 2500 };
        expect(await request('paiement', 'alice', 'POST', body), 503);
        assert.ok((await database('reservations').collection('reservations').findOne({ _id: new ObjectId(booking._id) })).paidAt);
        const query = { reservationId: new ObjectId(booking._id) };
        assert.equal((await database('payments').collection('paiements').findOne(query)).reconciliation, 'en_attente');
        await stop('payments'); await start('payments');
        reservationsUnavailable = false;
        await eventually(async () => (await database('payments').collection('paiements').findOne(query))?.reconciliation === 'confirmee');
        expect(await request('paiement', 'alice', 'POST', body), 201);
        assert.equal(await database('payments').collection('paiements').countDocuments(query), 1);
    });

    await t.test('panne Notifications : paiement conservé et reprise de la file', async () => {
        await stop('notifications');
        const booking = await newBooking();
        expect(await request('paiement', 'alice', 'POST', { reservationId: booking._id, montant: 2500 }), 201);
        const query = { _id: new ObjectId(booking._id) };
        assert.equal((await database('reservations').collection('reservations').findOne(query)).confirmationEmailPending, true);
        expect(await request('catalogue', null), 200);
        await start('notifications');
        await eventually(async () => !(await database('reservations').collection('reservations').findOne(query)).confirmationEmailPending);
        const jobs = await database('notifications').collection('notifications').find({ reservationId: query._id }).toArray();
        assert.equal(jobs.length, 2); assert.ok(jobs.every(job => job.statut === 'en_attente'));
        // Deleting the public booking retains the receipt needed by payment retries.
        expect(await request(`reservation/${booking._id}`, 'partner', 'DELETE'), 204);
        expect(await request(`reservation/${booking._id}`, 'alice'), 404);
        assert.ok((await database('reservations').collection('reservations').findOne(query)).paiementAccepte);
    });

    await t.test('service indisponible : erreur 503, autres domaines accessibles', async () => {
        await stop('reservations');
        expect(await request('reservation', 'alice'), 503);
        expect(await request(`catalogue/${offer._id}/planning`, null), 503);
        expect(await request('catalogue', null), 200);
        await start('reservations');
        assert.equal((await fetch(`http://127.0.0.1:${ports.gateway}/ready`)).status, 200);
    });

    await t.test('désactivation d’un compte et cloisonnement des données', async () => {
        expect(await request(`auth/comptes/${users.bob._id}`, 'admin', 'PATCH', { actif: false }), 200);
        expect(await request('reservation', 'bob'), 401);
        const allowed = { identity: ['partenaires', 'sessionsPartenaires'], catalogue: ['catalogues', 'recherches'], reservations: ['reservations'], payments: ['paiements'], notifications: ['notifications'] };
        for (const [name, collections] of Object.entries(allowed)) {
            const actual = (await database(name).listCollections().toArray()).map(item => item.name);
            assert.ok(actual.every(name => collections.includes(name)), `${name}: ${actual}`);
        }
        const internal = await fetch(`http://127.0.0.1:${ports.identity}/internal/accounts/${users.alice._id}`, { headers: { 'X-Internal-Token': secret } });
        const account = BSON.EJSON.parse(await internal.text());
        assert.equal(account.passwordHash, undefined); assert.ok(account._id instanceof ObjectId);
    });
});
