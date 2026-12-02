const { ObjectId } = require('mongodb');
const { getDb } = require('../db');

const reservations = () => getDb().collection('reservations');


const { reservationData } = require('./reservationModel');
const { expirationDates, isExpired } = require('./reservationExpiration');
const { ownFilter, isOwn } = require('../Auth/authMiddleware');

async function newReservation(req, res) {
    const isUsager = req.utilisateur.role === 'usager';
    if (isUsager && !req.body?.catalogueId) return res.status(400).json({ message: 'Choisissez une offre du catalogue pour réserver.' });
    if (isUsager && req.body.status !== undefined && req.body.status !== 'en_attente') return res.status(403).json({ message: 'Seul un partenaire peut choisir un autre statut.' });
    const reservation = { status: 'en_attente', ...reservationData(req.body), ...expirationDates() };
    if (isUsager) {
        // Le compte propriétaire vient de la session, jamais du formulaire.
        reservation.usagerId = req.utilisateur._id;
        reservation.status = 'en_attente';
        if (!reservation.nom) reservation.nom = req.utilisateur.nom;
    } else {
        reservation.partenaireId = req.utilisateur._id;
    }
    if (!isUsager && req.body.usagerId) {
        if (typeof req.body.usagerId !== 'string' || !ObjectId.isValid(req.body.usagerId)) return res.status(400).json({ message: 'Identifiant usager invalide.' });
        const usager = await getDb().collection('partenaires').findOne({ _id: new ObjectId(req.body.usagerId), role: 'usager', actif: true });
        if (!usager) return res.status(400).json({ message: 'Usager actif introuvable.' });
        reservation.usagerId = usager._id;
    }
    if (reservation.catalogueId) {
        const reference = await getDb().collection('catalogues').findOne({ _id: reservation.catalogueId });
        if (!reference) return res.status(400).json({ message: 'Référence vers catalogues introuvable.' });
    }
    const { insertedId } = await reservations().insertOne(reservation);
    reservation._id = insertedId;
    res.status(201).location(`${req.baseUrl}/${reservation._id}`).json(reservation);
}

async function getReservation(req, res) {
    res.json((await reservations().find(ownFilter(req)).toArray()).filter(reservation => !isExpired(reservation)));
}

async function getReservationById(req, res) {
    const reservation = await reservations().findOne({ _id: new ObjectId(req.params.id) });
    if (!reservation || !isOwn(req, reservation)) return res.status(404).json({ message: 'Reservation introuvable.' });
    if (isExpired(reservation)) return res.status(410).json({ message: 'Cette r?servation a expir? apr?s 15 minutes sans paiement.' });
    res.json(reservation);
}

async function updateReservation(req, res) {
    const _id = new ObjectId(req.params.id);
    const changes = reservationData(req.body);
    if (changes.catalogueId) {
        const reference = await getDb().collection('catalogues').findOne({ _id: changes.catalogueId });
        if (!reference) return res.status(400).json({ message: 'Référence vers catalogues introuvable.' });
    }
    const reservation = await reservations().findOneAndUpdate(
        { _id },
        { $set: changes },
        { returnDocument: 'after' }
    );
    if (!reservation) return res.status(404).json({ message: 'Reservation introuvable.' });
    if (isExpired(reservation)) return res.status(410).json({ message: 'Cette r?servation a expir? apr?s 15 minutes sans paiement.' });
    res.json(reservation);
}

async function deleteReservation(req, res) {
    const result = await reservations().deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: 'Reservation introuvable.' });
    res.status(204).end();
}

module.exports = { newReservation, getReservation, getReservationById, updateReservation, deleteReservation };

