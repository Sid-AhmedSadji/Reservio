const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

test('Catalogue Atlas et reprise des reservations sans Temporal', async t => {
    const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replica.getUri();
    process.env.MONGODB_DB_NAME = 'simplified';
    const mongo = require('../shared/mongo');
    const store = require('../shared/store');
    const { applyOffer, searchFilter } = require('../services/catalogue');
    const { startSagaWorker } = require('../services/reservations/saga/worker');
    await store.initialize();
    let stop;
    const until = async predicate => {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) { if (await predicate()) return; await new Promise(r => setTimeout(r, 50)); }
        assert.fail('Le traitement ne reprend pas');
    };
    try {
        await t.test('les doublons et anciennes revisions ne remplacent pas une offre recente', async () => {
            const offers = mongo.getDb().collection('offers');
            await applyOffer(offers, { _id: 'offer', revision: 2, titre: 'Stage a+b', zone: 'Paris' });
            await applyOffer(offers, { _id: 'offer', revision: 1, titre: 'Ancien' });
            await applyOffer(offers, { _id: 'offer', revision: 2, titre: 'Doublon' });
            assert.equal((await offers.findOne({ _id: 'offer' })).titre, 'Stage a+b');
            assert.equal(await offers.countDocuments(searchFilter('a+b', 'paris')), 1);
            assert.equal(await offers.countDocuments(searchFilter('.*', '')), 0);
            await Promise.all([3, 4].map(revision => applyOffer(offers, { _id: 'offer', revision, titre: 'Nouveau' })));
            assert.equal((await offers.findOne({ _id: 'offer' })).revision, 4);
            assert.throws(() => searchFilter({ $ne: null }, ''), /Recherche invalide/);
        });
        await t.test('un redemarrage reprend un paiement en attente sans dupliquer sa commande', async () => {
            await store.transaction(async tx => {
                await store.put(tx, 'reservation', { _id: 'booking', bookingKey: 'offer:slot', montant: 100, status: 'en_attente' });
                await store.occupy(tx, { _id: 'booking', bookingKey: 'offer:slot', catalogueId: 'offer', creneauId: 'slot' });
                await store.put(tx, 'saga', { _id: 'booking', state: 'WAIT_PAYMENT', paymentRequested: true, deadlineAt: new Date(Date.now() + 60000).toISOString(), history: [] });
            });
            stop = startSagaWorker();
            await until(async () => (await store.get(null, 'saga', 'booking')).state === 'DEBIT_PENDING');
            await stop(); stop = undefined;
            await store.put(null, 'reply', { _id: 'booking:DebiterClient', type: 'PaiementRefuse' });
            stop = startSagaWorker();
            await until(async () => (await store.get(null, 'saga', 'booking')).state === 'CANCELLED');
            assert.equal((await store.get(null, 'reservation', 'booking')).status, 'annulee');
            assert.equal((await store.occupied('offer')).length, 0);
            assert.equal(await mongo.getDb().collection('outbox').countDocuments({ 'message.type': 'DebiterClient' }), 1);
        });
    } finally { await stop?.(); await store.close(); await replica.stop(); }
});
