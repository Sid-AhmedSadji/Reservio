const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const paiementService = require('./paiementService');

const paiements = () => getDb().collection('paiements');


function paiementData(body = {}) {
    const data = {};
    if (body.nom !== undefined) data.nom = body.nom;
    if (body.description !== undefined) data.description = body.description;
    return data;
}

async function newPaiement(req, res) {
    const { montant, devise = 'EUR', scenario = 'accepte' } = req.body || {};
    if (!Number.isSafeInteger(montant) || montant <= 0) {
        return res.status(400).json({ message: 'Le montant doit être un entier positif en centimes.' });
    }
    if (devise !== 'EUR' || !['accepte', 'refuse', 'indisponible'].includes(scenario)) {
        return res.status(400).json({ message: 'Devise attendue : EUR. Scénarios : accepte, refuse, indisponible.' });
    }

    const resultat = await paiementService.creerPaiement({ montant, devise, scenario });
    if (resultat.erreur) return res.status(503).json({ message: resultat.erreur });

    const paiement = { ...paiementData(req.body), ...resultat };
    await paiements().insertOne(paiement);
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
        { $set: paiementData(req.body) },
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

