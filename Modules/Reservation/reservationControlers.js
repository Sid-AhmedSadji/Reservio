const { ObjectId } = require('mongodb');
const { getDb } = require('../db');

const reservations = () => getDb().collection('reservations');


function reservationData(body = {}) {
    const data = {};
    if (body.nom !== undefined) data.nom = body.nom;
    if (body.description !== undefined) data.description = body.description;
    return data;
}

async function newReservation(req, res) {
    const reservation = reservationData(req.body);
    await reservations().insertOne(reservation);
    res.status(201).location(`${req.baseUrl}/${reservation._id}`).json(reservation);
}

async function getReservation(req, res) {
    res.json(await reservations().find().toArray());
}

async function getReservationById(req, res) {
    const reservation = await reservations().findOne({ _id: new ObjectId(req.params.id) });
    if (!reservation) return res.status(404).json({ message: 'Reservation introuvable.' });
    res.json(reservation);
}

async function updateReservation(req, res) {
    const reservation = await reservations().findOneAndUpdate(
        { _id: new ObjectId(req.params.id) },
        { $set: reservationData(req.body) },
        { returnDocument: 'after' }
    );
    if (!reservation) return res.status(404).json({ message: 'Reservation introuvable.' });
    res.json(reservation);
}

async function deleteReservation(req, res) {
    const result = await reservations().deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: 'Reservation introuvable.' });
    res.status(204).end();
}

module.exports = { newReservation, getReservation, getReservationById, updateReservation, deleteReservation };

