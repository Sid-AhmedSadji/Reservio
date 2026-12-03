const { test } = require('node:test');
const assert = require('node:assert/strict');
const { expirationDates, isExpired, initializeExpiration, protectPaidReservation } = require('../Modules/Reservation/reservationExpiration');
const { reservationData } = require('../Modules/Reservation/reservationModel');

test('expiration exacte à 15 minutes, sans prolongation par les champs utilisateur', () => {
    const now = new Date('2026-12-02T10:00:00Z');
    const reservation = expirationDates(now);
    assert.equal(reservation.expiresAt.toISOString(), '2026-12-02T10:15:00.000Z');
    assert.equal(isExpired(reservation, new Date('2026-12-02T10:14:59.999Z')), false);
    assert.equal(isExpired(reservation, new Date('2026-12-02T10:15:00Z')), true);
    assert.equal(isExpired({}, now), false);
    assert.deepEqual(reservationData({ expiresAt: '2099-01-01', paidAt: now, createdAt: now, paiementAccepte: {} }), {});
});

test('index TTL sur expiresAt, pas sur la date de création', async () => {
    let created;
    await initializeExpiration({ collection(name) {
        assert.equal(name, 'reservations');
        return { async createIndex(keys, options) { created = { keys, options }; } };
    } });
    assert.deepEqual(created, { keys: { expiresAt: 1 }, options: { name: 'reservation_expiration', expireAfterSeconds: 0 } });
});

test('paiement accepté : protection atomique uniquement avant échéance', async () => {
    const now = new Date('2026-12-02T10:00:00Z');
    const paiement = { statut: 'accepte', montant: 2500, reference: 'sim_test' };
    let reservation = { _id: 'id', expiresAt: new Date(now.getTime() + 1) };
    const collection = { async findOneAndUpdate(filter, update, options) {
        assert.deepEqual(filter, { _id: 'id', status: { $ne: 'annulee' }, paidAt: { $exists: false }, $or: [{ expiresAt: { $gt: now } }, { expiresAt: { $exists: false } }] });
        assert.equal(options.returnDocument, 'after');
        if (!reservation || (reservation.expiresAt && reservation.expiresAt <= now)) return null;
        Object.assign(reservation, update.$set);
        for (const key of Object.keys(update.$unset)) delete reservation[key];
        return reservation;
    } };
    assert.ok(await protectPaidReservation(collection, 'id', paiement, now));
    assert.equal(reservation.expiresAt, undefined);
    assert.equal(reservation.confirmationEmailPending, true);
    assert.deepEqual(reservation.paiementAccepte, paiement);
    assert.equal(isExpired(reservation, new Date('2099-01-01')), false);
    reservation = { _id: 'id', expiresAt: now };
    assert.equal(await protectPaidReservation(collection, 'id', paiement, now), null);
    reservation = null;
    assert.equal(await protectPaidReservation(collection, 'id', paiement, now), null);
});
