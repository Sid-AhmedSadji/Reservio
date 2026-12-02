const { ObjectId } = require('mongodb');
const { getDb } = require('../db');

const reservations = () => getDb().collection('reservations');


const { reservationData } = require('./reservationModel');
const { expirationDates, isExpired } = require('./reservationExpiration');

async function newReservation(req, res) {
    const reservation = { ...reservationData(req.body), ...expirationDates() };
    if (reservation.catalogueId) {
        const reference = await getDb().collection('catalogues').findOne({ _id: reservation.catalogueId });
        if (!reference) return res.status(400).json({ message: 'Référence vers catalogues introuvable.' });
    }
    const { insertedId } = await reservations().insertOne(reservation);
    reservation._id = insertedId;
    res.status(201).location(`${req.baseUrl}/${reservation._id}`).json(reservation);
}

async function getReservation(req, res) {
    res.json((await reservations().find().toArray()).filter(reservation => !isExpired(reservation)));
}

async function getReservationById(req, res) {
    const reservation = await reservations().findOne({ _id: new ObjectId(req.params.id) });
    if (!reservation) return res.status(404).json({ message: 'Reservation introuvable.' });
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

