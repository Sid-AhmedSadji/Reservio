const RESERVATION_TTL_MS = 15 * 60 * 1000;
function expirationDates(now = new Date()) {
    return { createdAt: now, expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS) };
}
function isExpired(reservation, now = new Date()) {
    return !!reservation.expiresAt && new Date(reservation.expiresAt) <= now;
}
async function initializeExpiration(db) {
    await db.collection('reservations').createIndex(
        { expiresAt: 1 }, { name: 'reservation_expiration', expireAfterSeconds: 0 }
    );
}
async function protectPaidReservation(collection, id, paiement, now = new Date()) {
    // Mise ? jour atomique face au TTL. La preuve reste dans la r?servation
    // m?me si l'?criture ult?rieure de l'historique des paiements ?choue.
    return collection.findOneAndUpdate(
        { _id: id, status: { $ne: 'annulee' }, paidAt: { $exists: false }, $or: [{ expiresAt: { $gt: now } }, { expiresAt: { $exists: false } }] },
        { $unset: { expiresAt: '' }, $set: { paidAt: now, paiementAccepte: paiement, confirmationEmailPending: true } },
        { returnDocument: 'after' }
    );
}
module.exports = { RESERVATION_TTL_MS, expirationDates, isExpired, initializeExpiration, protectPaidReservation };
