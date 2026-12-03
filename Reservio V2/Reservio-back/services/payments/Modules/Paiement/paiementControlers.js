const { ObjectId } = require('mongodb');
const { randomUUID, createHash } = require('node:crypto');
const { getDb } = require('../db');
const { rpc } = require('../../../../shared/rpc');
const { isExpired } = require('../../../../shared/expiration');
const { canAccessReservation, ownFilter, isOwn } = require('../../../../shared/ownership');
const { workerLoop } = require('../../../../shared/runtime');
const { paiementData, paiementRequest } = require('./paiementModel');
const paiementService = require('./paiementService');
const paiements = () => getDb().collection('paiements');
const publicPayment = ({ operationKey, fingerprint, hidden, ...payment }) => payment;

async function initializePayments(db) {
    await db.collection('paiements').createIndex({ operationKey: 1 }, { unique: true });
    await db.collection('paiements').createIndex({ reconciliation: 1 });
}
async function reconcile(payment) {
    if (payment.reconciliation !== 'en_attente') return payment;
    try {
        await rpc('reservations', `/bookings/${payment.reservationId}/confirm`, {
            method: 'POST', body: { ...publicPayment(payment), statut: 'accepte' },
        });
        await paiements().updateOne({ _id: payment._id, reconciliation: 'en_attente' }, {
            $set: { statut: 'accepte', reconciliation: 'confirmee', httpStatus: 201 },
        });
    } catch (error) {
        if (![400, 409, 410].includes(error.status)) throw error;
        // Simulation only: no money has moved. A real provider needs compensation.
        await paiements().updateOne({ _id: payment._id, reconciliation: 'en_attente' }, {
            $set: { statut: 'annule', reconciliation: 'rejetee', httpStatus: error.status, message: error.message },
        });
    }
    return paiements().findOne({ _id: payment._id });
}
async function newPaiement(req, res) {
    const demande = paiementRequest(req.body);
    const explicitKey = req.get('Idempotency-Key');
    if (explicitKey !== undefined && !/^[a-zA-Z0-9_-]{8,128}$/.test(explicitKey)) {
        return res.status(400).json({ message: 'Idempotency-Key : 8 à 128 caractères alphanumériques, tirets ou underscores.' });
    }
    const operationKey = `${req.utilisateur._id}:${explicitKey || (demande.data.reservationId ? `${demande.data.reservationId}:${demande.scenario}` : randomUUID())}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({ reservationId: demande.data.reservationId, montant: demande.montant, devise: demande.devise, scenario: demande.scenario })).digest('hex');
    let payment = await paiements().findOne({ operationKey });
    if (payment && payment.fingerprint !== fingerprint) return res.status(409).json({ message: 'Clé de paiement déjà utilisée pour une autre demande.' });
    if (!payment) {
        if (req.utilisateur.role === 'partenaire') demande.data.partenaireId = req.utilisateur._id;
        if (req.utilisateur.role === 'usager' && !demande.data.reservationId) return res.status(400).json({ message: 'Une réservation vous appartenant est obligatoire.' });
        if (demande.data.reservationId) {
            const reference = await rpc('reservations', '/bookings/' + demande.data.reservationId);
            if (!reference || !await canAccessReservation(req, reference)) return res.status(404).json({ message: 'Réservation introuvable.' });
            if (reference.paidAt || reference.status === 'annulee') return res.status(409).json({ message: 'Réservation déjà payée ou annulée.' });
            if (reference.montant !== demande.montant) return res.status(400).json({ message: 'Le montant doit correspondre au prix de la réservation.' });
            if (isExpired(reference)) return res.status(410).json({ message: 'La réservation a expiré.' });
            if (reference.partenaireId) demande.data.partenaireId = reference.partenaireId;
            if (reference.usagerId) demande.data.usagerId = reference.usagerId;
        }
        const result = await paiementService.creerPaiement(demande);
        if (result.erreur) return res.status(503).json({ message: result.erreur });
        const pending = result.statut === 'accepte' && !!demande.data.reservationId;
        const candidate = { _id: new ObjectId(), ...demande.data, ...result, operationKey, fingerprint,
            createdAt: new Date(), statut: pending ? 'en_attente' : result.statut,
            reconciliation: pending ? 'en_attente' : 'sans_confirmation', httpStatus: result.statut === 'refuse' ? 402 : 201 };
        try { await paiements().insertOne(candidate); payment = candidate; }
        catch (error) {
            if (error.code !== 11000) throw error;
            payment = await paiements().findOne({ operationKey });
            if (payment.fingerprint !== fingerprint) return res.status(409).json({ message: 'Clé de paiement déjà utilisée.' });
        }
    }
    // Persist the intent before the network call; the worker retries lost responses.
    payment = await reconcile(payment);
    res.status(payment.httpStatus).location(`${req.baseUrl}/${payment._id}`).json(publicPayment(payment));
}
async function getPaiement(req, res) {
    res.json((await paiements().find({ ...ownFilter(req), hidden: { $ne: true } }).toArray()).map(publicPayment));
}
async function getPaiementById(req, res) {
    const payment = await paiements().findOne({ _id: new ObjectId(req.params.id), hidden: { $ne: true } });
    if (!payment || !isOwn(req, payment)) return res.status(404).json({ message: 'Paiement introuvable.' });
    res.json(publicPayment(payment));
}
async function updatePaiement(req, res) {
    const payment = await paiements().findOneAndUpdate({ _id: new ObjectId(req.params.id), ...ownFilter(req), hidden: { $ne: true } },
        { $set: paiementData(req.body, { partial: true }) }, { returnDocument: 'after' });
    if (!payment) return res.status(404).json({ message: 'Paiement introuvable.' });
    res.json(publicPayment(payment));
}
async function deletePaiement(req, res) {
    const filter = { _id: new ObjectId(req.params.id), ...ownFilter(req), hidden: { $ne: true } };
    const current = await paiements().findOne(filter);
    if (!current) return res.status(404).json({ message: 'Paiement introuvable.' });
    if (current.reconciliation === 'en_attente') return res.status(409).json({ message: 'Paiement en cours de confirmation.' });
    // Keep idempotency evidence after hiding a payment from the UI.
    await paiements().updateOne(filter, { $set: { hidden: true } });
    res.status(204).end();
}
const startPaymentWorker = () => workerLoop(async () => {
    const pending = await paiements().find({ reconciliation: 'en_attente' }).limit(100).toArray();
    for (const payment of pending) {
        try { await reconcile(payment); }
        catch (error) { console.error(`Paiement ${payment._id} en attente : ${error.message}`); }
    }
});
module.exports = { newPaiement, getPaiement, getPaiementById, updatePaiement, deletePaiement, initializePayments, startPaymentWorker };
