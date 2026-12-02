const { ObjectId } = require('mongodb');
const { getDb } = require('../db');

const catalogues = () => getDb().collection('catalogues');


function catalogueData(body = {}) {
    const data = {};
    if (body.nom !== undefined) data.nom = body.nom;
    if (body.description !== undefined) data.description = body.description;
    return data;
}

async function newCatalogue(req, res) {
    const catalogue = catalogueData(req.body);
    await catalogues().insertOne(catalogue);
    res.status(201).location(`${req.baseUrl}/${catalogue._id}`).json(catalogue);
}

async function getCatalogue(req, res) {
    res.json(await catalogues().find().toArray());
}

async function getCatalogueById(req, res) {
    const catalogue = await catalogues().findOne({ _id: new ObjectId(req.params.id) });
    if (!catalogue) return res.status(404).json({ message: 'Catalogue introuvable.' });
    res.json(catalogue);
}

async function updateCatalogue(req, res) {
    const catalogue = await catalogues().findOneAndUpdate(
        { _id: new ObjectId(req.params.id) },
        { $set: catalogueData(req.body) },
        { returnDocument: 'after' }
    );
    if (!catalogue) return res.status(404).json({ message: 'Catalogue introuvable.' });
    res.json(catalogue);
}

async function deleteCatalogue(req, res) {
    const result = await catalogues().deleteOne({ _id: new ObjectId(req.params.id) });
    if (!result.deletedCount) return res.status(404).json({ message: 'Catalogue introuvable.' });
    res.status(204).end();
}

module.exports = { newCatalogue, getCatalogue, getCatalogueById, updateCatalogue, deleteCatalogue };
