const { ObjectId } = require('mongodb');
const { getDb } = require('../db');

const recherches = () => getDb().collection('recherches');


function rechercheData(body = {}) {
    const data = {};
    if (body.nom !== undefined) data.nom = body.nom;
    if (body.description !== undefined) data.description = body.description;
    return data;
}

async function newRecherche(req, res) {
    const recherche = rechercheData(req.body);
    await recherches().insertOne(recherche);
    res.status(201).location(`${req.baseUrl}/${recherche._id}`).json(recherche);
}

async function getRecherche(req, res) {
    res.json(await recherches().find().toArray());
}

async function getRechercheById(req, res) {
    const recherche = await recherches().findOne({ _id: new ObjectId(req.params.id) });
    if (!recherche) return res.status(404).json({ message: 'Recherche introuvable.' });
    res.json(recherche);
}

async function updateRecherche(req, res) {
    const recherche = await recherches().findOneAndUpdate(
        { _id: new ObjectId(req.params.id) },
        { $set: rechercheData(req.body) },
        { returnDocument: 'after' }
    );
    if (!recherche) return res.status(404).json({ message: 'Recherche introuvable.' });
    res.json(recherche);
}

async function deleteRecherche(req, res) {
    const result = await recherches().deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: 'Recherche introuvable.' });
    res.status(204).end();
}

module.exports = { newRecherche, getRecherche, getRechercheById, updateRecherche, deleteRecherche };

