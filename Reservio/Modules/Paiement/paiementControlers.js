const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const paiementService = require('./paiementService');
const { isExpired, protectPaidReservation } = require('../Reservation/reservationExpiration');

const paiements = () => getDb().collection('paiements');


const { paiementData, paiementRequest } = require('./paiementModel');

async function newPaiement(req, res) {
    const demande = paiementRequest(req.body);
    if (demande.data.reservationId) {
        const reference = await getDb().collection('reservations').findOne({ _id: demande.data.reservationId });
        if (!reference) return res.status(400).json({ message: 'Référence vers reservations introuvable.' });
        if (isExpired(reference)) return res.status(410).json({ message: 'La r?servation a expir?. Cr?ez une nouvelle r?servation.' });
    }
    const resultat = await paiementService.creerPaiement(demande);
    if (resultat.erreur) return res.status(503).json({ message: resultat.erreur });

    const paiement = { ...demande.data, ...resultat };
    if (paiement.statut === 'accepte' && paiement.reservationId) {
        const reservation = await protectPaidReservation(getDb().collection('reservations'), paiement.reservationId, paiement);
        if (!reservation) return res.status(410).json({ message: 'La r?servation a expir? ou a ?t? supprim?e pendant le paiement simul?.' });
    }
    const { insertedId } = await paiements().insertOne(paiement);
    paiement._id = insertedId;
    res.status(paiement.statut === 'refuse' ? 402 : 201)
        .location(`${req.baseUrl}/${paiement._id}`).json(paiement);
}

async function getPaiement(req, res) {
    res.json(await paiements().find().toArray());
}

async function getPaiementById(req, res) {
    const paiement = await paiements().findOne({ _id: new ObjectId(req.params.id) });
    if (!paiement) return res.status(404).json({ message: 'Paiement introuvable.' });
    res.json(paiement);
}

async function updatePaiement(req, res) {
    const paiement = await paiements().findOneAndUpdate(
        { _id: new ObjectId(req.params.id) },
        { $set: paiementData(req.body, { partial: true }) },
        { returnDocument: 'after' }
    );
    if (!paiement) return res.status(404).json({ message: 'Paiement introuvable.' });
    res.json(paiement);
}

async function deletePaiement(req, res) {
    const result = await paiements().deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: 'Paiement introuvable.' });
    res.status(204).end();
}

module.exports = { newPaiement, getPaiement, getPaiementById, updatePaiement, deletePaiement };

