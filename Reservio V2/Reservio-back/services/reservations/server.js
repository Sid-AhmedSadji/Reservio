const { createService, startService } = require('../../shared/runtime');
const { send, decode } = require('../../shared/rpc');
const { resourceAccess } = require('../../shared/resourceAccess');
const { ObjectId } = require('mongodb');
const db = require('./Modules/db');
const { initializeExpiration, isExpired, protectPaidReservation } = require('./Modules/Reservation/reservationExpiration');
const { initializeBookings } = require('./Modules/Reservation/bookingService');
const { startPublisher } = require('./confirmationPublisher');
const app = createService('reservations');
const bookings = () => db.getDb().collection('reservations');
app.use('/API/V1/reservation', resourceAccess('reservation'), require('./Modules/Reservation/reservationRoutes'));
app.get('/internal/bookings/:id', async (req, res) => send(res, await bookings().findOne({ _id: new ObjectId(req.params.id) })));
app.get('/internal/occupied/:id', async (req, res) => {
    const rows = await bookings().find({ catalogueId: new ObjectId(req.params.id), bookingKey: { $exists: true } },
        { projection: { creneauId: 1, status: 1, expiresAt: 1 } }).toArray();
    send(res, rows.filter(item => !isExpired(item)));
});
app.post('/internal/bookings/:id/confirm', async (req, res) => {
    const id = new ObjectId(req.params.id);
    const payment = decode(req);
    const current = await bookings().findOne({ _id: id });
    if (!current) return res.status(410).json({ message: 'Réservation supprimée ou expirée.' });
    // Replay after a lost response must acknowledge the original operation.
    if (current.paiementAccepte?._id?.equals(payment._id)) return send(res, current);
    if (current.paidAt || current.status === 'annulee') return res.status(409).json({ message: 'Réservation déjà payée ou annulée.' });
    if (payment.statut !== 'accepte' || payment.devise !== 'EUR' || payment.montant !== current.montant || !payment._id || !payment.reservationId?.equals(id)) {
        return res.status(400).json({ message: 'Paiement incompatible avec la réservation.' });
    }
    const result = await protectPaidReservation(bookings(), id, payment);
    if (!result) {
        const latest = await bookings().findOne({ _id: id });
        if (latest?.paiementAccepte?._id?.equals(payment._id)) return send(res, latest);
        return res.status(410).json({ message: 'Réservation expirée ou modifiée pendant le paiement.' });
    }
    send(res, result);
});
startService('reservations', app, async database => { await initializeExpiration(database); await initializeBookings(database); }, startPublisher)
    .catch(error => { console.error(error.message); process.exitCode = 1; });
