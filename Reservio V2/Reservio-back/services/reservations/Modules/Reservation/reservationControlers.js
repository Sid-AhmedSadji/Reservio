const { rpc } = require('../../../../shared/rpc');
const { ObjectId } = require('mongodb');
const db = require('../db');
const { reservationData } = require('./reservationModel');
const { expirationDates, isExpired } = require('./reservationExpiration');
const { reservationScope, canAccessReservation, bookingKey } = require('./bookingService');
const { canManageCatalogue } = require('../../../../shared/catalogueAccess');
const { validEmail, queueConfirmation } = require('../../confirmationPublisher');
const reservations = () => db.getDb().collection('reservations');

async function newReservation(req, res) {
    const body = req.body || {};
    if (typeof body.catalogueId !== 'string' || !ObjectId.isValid(body.catalogueId) || typeof body.creneauId !== 'string' || !ObjectId.isValid(body.creneauId)) return res.status(400).json({ message: 'Une offre et un créneau valides sont obligatoires.' });
    if (body.nombrePersonnes !== undefined && body.nombrePersonnes !== 1) return res.status(400).json({ message: 'Un créneau accueille exactement une personne.' });
    if (body.status !== undefined && body.status !== 'en_attente') return res.status(400).json({ message: 'Une nouvelle réservation commence en attente.' });
    const catalogue = await rpc('catalogue', '/offers/' + body.catalogueId);
    if (!catalogue || !catalogue.partenaireId) return res.status(400).json({ message: 'Offre indisponible ou sans partenaire propriétaire.' });
    if (req.utilisateur.role === 'partenaire' && !canManageCatalogue(req.utilisateur, catalogue)) return res.status(403).json({ message: 'Vous ne gérez pas ce catalogue.' });
    const slot = (catalogue.creneaux || []).find(item => String(item._id) === body.creneauId);
    if (!slot || slot.debut <= new Date()) return res.status(400).json({ message: 'Ce créneau est introuvable ou a déjà commencé.' });
    const montant = Math.round(Number(catalogue.prix) * 100);
    if (!Number.isSafeInteger(montant) || montant <= 0) return res.status(400).json({ message: 'Le prix de cette offre est invalide.' });
    const reservation = { ...reservationData(body), ...expirationDates(), status: 'en_attente', partenaireId: catalogue.partenaireId, creneauId: slot._id, dateDebut: slot.debut, dateFin: slot.fin, nombrePersonnes: 1, montant, bookingKey: bookingKey(catalogue._id, slot._id) };
    if (req.utilisateur.role === 'usager') {
        reservation.usagerId = req.utilisateur._id;
        if (!reservation.nom) reservation.nom = req.utilisateur.nom;
    } else if (body.usagerId) {
        if (typeof body.usagerId !== 'string' || !ObjectId.isValid(body.usagerId)) return res.status(400).json({ message: 'Identifiant usager invalide.' });
        const user = await rpc('identity', '/accounts/' + body.usagerId + '?role=usager&active=true');
        if (!user) return res.status(400).json({ message: 'Usager actif introuvable.' });
        reservation.usagerId = user._id;
    }
    if (typeof reservation.nom !== 'string' || !reservation.nom.trim()) return res.status(400).json({ message: 'Le nom de la personne est obligatoire.' });
    if (req.utilisateur.role === 'partenaire' && !reservation.usagerId && body.emailClient) {
        if (!validEmail(body.emailClient)) return res.status(400).json({ message: 'Adresse e-mail du client invalide.' });
        reservation.emailClient = body.emailClient.trim();
    }
    // Libère une réservation échue sans attendre le moniteur TTL. Le filtre est
    // réévalué atomiquement : un paiement qui a retiré expiresAt reste protégé.
    await reservations().deleteMany({ bookingKey: reservation.bookingKey, expiresAt: { $lte: new Date() } });
    try {
        const { insertedId } = await reservations().insertOne(reservation);
        res.status(201).location(`${req.baseUrl}/${insertedId}`).json({ ...reservation, _id: insertedId });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Ce créneau vient d’être réservé. Choisissez un autre créneau.' });
        throw error;
    }
}
async function getReservation(req, res) {
    res.json((await reservations().find({ ...await reservationScope(req), hidden: { $ne: true } }).toArray()).filter(item => !isExpired(item)));
}
async function getReservationById(req, res) {
    const reservation = await reservations().findOne({ _id: new ObjectId(req.params.id) });
    if (!reservation || reservation.hidden || !await canAccessReservation(req, reservation)) return res.status(404).json({ message: 'Réservation introuvable.' });
    if (isExpired(reservation)) return res.status(410).json({ message: 'Cette réservation a expiré.' });
    res.json(reservation);
}
async function updateReservation(req, res) {
    const _id = new ObjectId(req.params.id);
    const current = await reservations().findOne({ _id });
    if (!current || current.hidden || !await canAccessReservation(req, current)) return res.status(404).json({ message: 'Réservation introuvable ou accès refusé.' });
    if (isExpired(current)) return res.status(410).json({ message: 'Cette réservation a expiré.' });
    for (const key of ['catalogueId', 'creneauId', 'usagerId', 'partenaireId']) if (Object.hasOwn(req.body || {}, key)) return res.status(400).json({ message: 'L’offre, le créneau et le propriétaire sont fixes. Créez une autre réservation pour changer de créneau.' });
    const changes = reservationData(req.body);
    if (current.status === 'annulee' && changes.status && changes.status !== 'annulee') return res.status(409).json({ message: 'Une réservation annulée ne peut pas être réactivée.' });
    const update = { $set: changes };
    if (changes.status === 'annulee') update.$unset = { bookingKey: '', expiresAt: '' };
    const result = await reservations().findOneAndUpdate({ _id, status: current.status, $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: new Date() } }] }, update, { returnDocument: 'after' });
    if (!result) return res.status(409).json({ message: 'La réservation a changé ou a expiré. Actualisez la page.' });
    res.json(result);
}
async function deleteReservation(req, res) {
    const _id = new ObjectId(req.params.id);
    const current = await reservations().findOne({ _id });
    if (!current || current.hidden || !await canAccessReservation(req, current)) return res.status(404).json({ message: 'Réservation introuvable ou accès refusé.' });
    // Transférer les confirmations durables avant de supprimer la réservation.
    await queueConfirmation(db.getDb(), current);
    // Keep an accepted payment receipt for retries after a lost HTTP response.
    const result = current.paidAt
        ? await reservations().updateOne({ _id, paidAt: current.paidAt, hidden: { $ne: true } }, { $set: { hidden: true }, $unset: { bookingKey: '' } })
        : await reservations().deleteOne({ _id, paidAt: { $exists: false } });
    if (!(result.deletedCount || result.modifiedCount)) return res.status(409).json({ message: 'La réservation a changé pendant la suppression. Actualisez la page.' });
    res.status(204).end();
}
module.exports = { newReservation, getReservation, getReservationById, updateReservation, deleteReservation };
