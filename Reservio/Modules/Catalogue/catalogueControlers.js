const { ObjectId } = require('mongodb');
const db = require('../db');
const { catalogueData } = require('./catalogueModel');
const { canManageCatalogue, managementFilter } = require('./catalogueAccess');
const { parseSlot } = require('../Reservation/bookingService');
const { isExpired } = require('../Reservation/reservationExpiration');
const catalogueCache = require('./catalogueCache');
const catalogues = () => db.getDb().collection('catalogues');

async function newCatalogue(req, res) {
    const catalogue = catalogueData(req.body);
    let owner = req.utilisateur;
    if (req.utilisateur.role === 'admin') {
        if (typeof req.body?.partenaireId !== 'string' || !ObjectId.isValid(req.body.partenaireId)) return res.status(400).json({ message: 'Sélectionnez le partenaire propriétaire.' });
        owner = await db.getDb().collection('partenaires').findOne({ _id: new ObjectId(req.body.partenaireId), role: 'partenaire', actif: true });
        if (!owner) return res.status(400).json({ message: 'Partenaire actif introuvable.' });
    } else if (req.body?.partenaireId && String(req.body.partenaireId) !== String(owner._id)) return res.status(403).json({ message: 'Vous ne pouvez créer que vos propres catalogues.' });
    Object.assign(catalogue, { partenaireId: owner._id, partenaire: owner.nom || 'Partenaire', creneaux: [], archive: false });
    const { insertedId } = await catalogues().insertOne(catalogue);
    await catalogueCache.invalidate();
    res.status(201).location(`${req.baseUrl}/${insertedId}`).json({ ...catalogue, _id: insertedId });
}
async function getCatalogue(req, res) {
    const filter = { archive: { $ne: true } };
    const literalPattern = (name) => {
        const value = req.query[name];
        if (value === undefined) return '';
        if (typeof value !== 'string' || value.length > 200) {
            throw Object.assign(new Error('Critère de recherche invalide (200 caractères maximum).'), { status: 400 });
        }
        return value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    };
    const keyword = literalPattern('q');
    const zone = literalPattern('zone');
    if (keyword) filter.$or = ['titre', 'description', 'zone', 'adresse', 'partenaire'].map(field => ({ [field]: { $regex: keyword, $options: 'i' } }));
    if (zone) filter.zone = { $regex: zone, $options: 'i' };
    const { rows, status } = await catalogueCache.read({ keyword, zone }, () => catalogues().find(filter).toArray());
    res.set('X-Cache', status);
    res.json(rows);
}
async function getCatalogueById(req, res) {
    const catalogue = await catalogues().findOne({ _id: new ObjectId(req.params.id), archive: { $ne: true } });
    if (!catalogue) return res.status(404).json({ message: 'Catalogue introuvable.' });
    res.json(catalogue);
}
async function updateCatalogue(req, res) {
    const _id = new ObjectId(req.params.id);
    const current = await catalogues().findOne({ _id, archive: { $ne: true } });
    if (!current || !canManageCatalogue(req.utilisateur, current)) return res.status(404).json({ message: 'Catalogue introuvable ou accès refusé.' });
    const changes = catalogueData(req.body);
    delete changes.partenaire;
    if (Object.hasOwn(req.body || {}, 'creneaux')) return res.status(400).json({ message: 'Utilisez le planning pour ajouter des créneaux.' });
    if (req.body?.partenaireId && String(req.body.partenaireId) !== String(current.partenaireId)) {
        if (req.utilisateur.role !== 'admin' || current.partenaireId) return res.status(403).json({ message: 'Le propriétaire du catalogue ne peut pas être modifié.' });
        if (!ObjectId.isValid(req.body.partenaireId)) return res.status(400).json({ message: 'Identifiant partenaire invalide.' });
        const owner = await db.getDb().collection('partenaires').findOne({ _id: new ObjectId(req.body.partenaireId), role: 'partenaire', actif: true });
        if (!owner) return res.status(400).json({ message: 'Partenaire actif introuvable.' });
        changes.partenaireId = owner._id; changes.partenaire = owner.nom;
    }
    const filter = { _id, archive: { $ne: true }, ...managementFilter(req.utilisateur) };
    if (changes.partenaireId) filter.partenaireId = { $exists: false };
    const result = await catalogues().findOneAndUpdate(filter, { $set: changes }, { returnDocument: 'after' });
    if (!result) return res.status(409).json({ message: 'Le catalogue a été modifié. Actualisez la page.' });
    await catalogueCache.invalidate();
    res.json(result);
}
async function deleteCatalogue(req, res) {
    // Archivage : conserve les créneaux et les références des réservations existantes.
    const result = await catalogues().findOneAndUpdate({ _id: new ObjectId(req.params.id), ...managementFilter(req.utilisateur), archive: { $ne: true } }, { $set: { archive: true } }, { returnDocument: 'after' });
    if (!result) return res.status(404).json({ message: 'Catalogue introuvable ou accès refusé.' });
    await catalogueCache.invalidate();
    res.status(204).end();
}
async function getPlanning(req, res) {
    const catalogue = await catalogues().findOne({ _id: new ObjectId(req.params.id), archive: { $ne: true } });
    if (!catalogue) return res.status(404).json({ message: 'Catalogue introuvable.' });
    const reservations = await db.getDb().collection('reservations').find({ catalogueId: catalogue._id, bookingKey: { $exists: true } }).toArray();
    const occupied = new Set(reservations.filter(item => item.status !== 'annulee' && !isExpired(item)).map(item => String(item.creneauId)));
    const now = new Date();
    res.json({ catalogueId: catalogue._id, creneaux: (catalogue.creneaux || []).map(slot => ({ ...slot, disponible: slot.debut > now && !occupied.has(String(slot._id)), etat: slot.debut <= now ? 'passe' : occupied.has(String(slot._id)) ? 'reserve' : 'disponible' })).sort((a, b) => a.debut - b.debut) });
}
async function addSlot(req, res) {
    const _id = new ObjectId(req.params.id);
    const catalogue = await catalogues().findOne({ _id, archive: { $ne: true } });
    if (!catalogue || !canManageCatalogue(req.utilisateur, catalogue)) return res.status(404).json({ message: 'Catalogue introuvable ou accès refusé.' });
    if (!catalogue.partenaireId) return res.status(400).json({ message: 'Attribuez d’abord ce catalogue à un partenaire.' });
    const slot = parseSlot(req.body);
    // Vérification et insertion atomiques, même lors d'ajouts simultanés.
    const result = await catalogues().findOneAndUpdate({ _id, ...managementFilter(req.utilisateur), archive: { $ne: true }, creneaux: { $not: { $elemMatch: { debut: { $lt: slot.fin }, fin: { $gt: slot.debut } } } } }, { $push: { creneaux: slot } }, { returnDocument: 'after' });
    if (!result) return res.status(409).json({ message: 'Ce créneau chevauche un créneau existant ou le catalogue est indisponible.' });
    await catalogueCache.invalidate();
    res.status(201).json(slot);
}
module.exports = { newCatalogue, getCatalogue, getCatalogueById, updateCatalogue, deleteCatalogue, getPlanning, addSlot };
