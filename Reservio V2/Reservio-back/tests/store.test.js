const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

test('MongoDB : transactions, concurrence et reprise des messages', { timeout: 120000 }, async t => {
    const replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = replica.getUri();
    process.env.MONGODB_DB_NAME = 'store_test';
    const store = require('../event/shared/store');
    const mongo = require('../event/shared/mongo');
    try {
        await store.initialize();
        await t.test('un seul gagnant pour un créneau, aucune saga orpheline', async () => {
            const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => store.transaction(async tx => {
                const booking = { _id: String(i), bookingKey: 'offer:slot', catalogueId: 'offer', creneauId: 'slot' };
                await store.occupy(tx, booking);
                await store.put(tx, 'reservation', booking);
                await store.put(tx, 'saga', { _id: booking._id, state: 'WAIT_PAYMENT' });
            })));
            assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
            assert.equal((await store.all('reservation')).length, 1);
            assert.equal((await store.all('saga')).length, 1);
            assert.deepEqual(await store.occupied('offer'), [{ creneauId: 'slot' }]);
            assert.ok(results.filter(r => r.status === 'rejected').every(r => r.reason.status === 409));
        });
        await t.test('une erreur annule document, créneau et événement', async () => {
            await assert.rejects(store.transaction(async tx => {
                await store.occupy(tx, { _id: 'abort', bookingKey: 'offer:abort', catalogueId: 'offer', creneauId: 'abort' });
                await store.put(tx, 'reservation', { _id: 'abort' });
                await store.emit(tx, { id: 'abort-event' });
                throw Error('abort');
            }), /abort/);
            assert.equal(await store.get(null, 'reservation', 'abort'), undefined);
            assert.equal(await mongo.getDb().collection('outbox').countDocuments({ _id: 'abort-event' }), 0);
            assert.equal((await store.occupied('offer')).length, 1);
        });
        await t.test('messages concurrents dédupliqués et message échoué rejouable', async () => {
            const handler = tx => store.put(tx, 'counter', { _id: 'once', count: 1 });
            await assert.rejects(store.consume({ id: 'retry' }, async tx => { await handler(tx); throw Error('retry'); }), /retry/);
            assert.equal(await store.get(null, 'counter', 'once'), undefined);
            await Promise.all(Array.from({ length: 6 }, () => store.consume({ id: 'retry' }, async tx => {
                const previous = await store.get(tx, 'counter', 'once');
                await store.put(tx, 'counter', { _id: 'once', count: (previous?.count || 0) + 1 });
            })));
            assert.equal((await store.get(null, 'counter', 'once')).count, 1);
        });
        await t.test('débit et remboursement concurrents ne recréent pas un débit', async () => {
            const { handle } = require('../event/services/payments');
            const { message } = require('../event/shared/messages');
            await Promise.all([
                handle(message('DebiterClient', 'payment-race', { montant: 100, scenario: 'accepte' }, { id: 'debit-race' })),
                handle(message('RembourserClient', 'payment-race', { montant: 100 }, { id: 'refund-race' })),
            ]);
            await handle(message('DebiterClient', 'payment-race', { montant: 100, scenario: 'accepte' }, { id: 'late-debit' }));
            const payment = await store.get(null, 'paiement', 'payment-race');
            assert.equal(payment.refundRequested, true);
            assert.ok(['neutralise', 'rembourse'].includes(payment.statut));
        });
        await t.test('échec de publication : événement conservé puis publié', async () => {
            await store.transaction(tx => store.emit(tx, { id: 'retry-publish' }));
            await assert.rejects(store.publish(async () => { throw Error('offline'); }), /offline/);
            assert.equal((await mongo.getDb().collection('outbox').findOne({ _id: 'retry-publish' })).publishedAt, null);
            const ids = [];
            await store.publish(async event => ids.push(event.id));
            assert.ok(ids.includes('retry-publish'));
            assert.ok((await mongo.getDb().collection('outbox').findOne({ _id: 'retry-publish' })).publishedAt instanceof Date);
        });
        await t.test('annulation : libération du créneau dans la transaction', async () => {
            const [booking] = await store.all('reservation');
            await store.transaction(async tx => {
                await store.release(tx, booking._id);
                await store.put(tx, 'reservation', { ...booking, status: 'annulee' });
            });
            assert.deepEqual(await store.occupied('offer'), []);
        });
    } finally { await store.close(); await replica.stop(); }
});
