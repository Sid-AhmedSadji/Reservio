const { rpc } = require('../../shared/rpc');
const { workerLoop } = require('../../shared/runtime');
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);

// The pending marker is committed atomically with payment acceptance.
// It is only removed after the notification service has persisted both jobs.
async function queueConfirmation(db, reservation) {
    if (!reservation.confirmationEmailPending || !reservation.paidAt) return;
    const [client, partner, catalogue] = await Promise.all([
        reservation.usagerId ? rpc('identity', '/accounts/' + reservation.usagerId) : null,
        reservation.partenaireId ? rpc('identity', '/accounts/' + reservation.partenaireId) : null,
        reservation.catalogueId ? rpc('catalogue', '/offers/' + reservation.catalogueId + '?includeArchived=true') : null,
    ]);
    await rpc('notifications', '/confirmations', { method: 'POST', body: { reservation, client, partner, catalogue } });
    await db.collection('reservations').updateOne({ _id: reservation._id, paidAt: reservation.paidAt }, { $unset: { confirmationEmailPending: '' } });
}
const startPublisher = db => workerLoop(async () => {
    const pending = await db.collection('reservations').find({ confirmationEmailPending: true }).limit(100).toArray();
    for (const reservation of pending) {
        try { await queueConfirmation(db, reservation); }
        catch (error) { console.error(`Confirmation ${reservation._id} en attente : ${error.message}`); }
    }
});
module.exports = { validEmail, queueConfirmation, startPublisher };
