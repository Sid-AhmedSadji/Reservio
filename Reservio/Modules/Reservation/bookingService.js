const db = require('../db');
const { ObjectId } = require('mongodb');
const { canManageCatalogue } = require('../Catalogue/catalogueAccess');

function parseSlot(body = {}, now = new Date()) {
    const dates = ['debut', 'fin'].map(key => {
        const value = body[key];
        if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw Object.assign(new Error('Dates ISO avec fuseau horaire obligatoires.'), { status: 400 });
        return new Date(value);
    });
    if (dates[0] <= now || dates[1] <= dates[0]) throw Object.assign(new Error('Le créneau doit être futur, avec une fin après le début.'), { status: 400 });
    return { _id: new ObjectId(), debut: dates[0], fin: dates[1] };
}
async function initializeBookings(database) {
    // Les anciennes réservations sans créneau sont conservées hors de cet index.
    await database.collection('reservations').createIndex({ bookingKey: 1 }, { name: 'unique_booking_slot', unique: true, partialFilterExpression: { bookingKey: { $type: 'string' } } });
}
async function reservationScope(req) {
    if (req.utilisateur.role === 'usager') return { usagerId: req.utilisateur._id };
    if (req.utilisateur.role === 'admin') return {};
    const catalogues = await db.getDb().collection('catalogues').find({ partenaireId: req.utilisateur._id }).toArray();
    return { catalogueId: { $in: catalogues.map(item => item._id) } };
}
async function canAccessReservation(req, reservation) {
    if (req.utilisateur.role === 'admin') return true;
    if (req.utilisateur.role === 'usager') return String(reservation.usagerId) === String(req.utilisateur._id);
    if (!reservation.catalogueId) return false;
    const catalogue = await db.getDb().collection('catalogues').findOne({ _id: reservation.catalogueId });
    return !!catalogue && canManageCatalogue(req.utilisateur, catalogue);
}
function bookingKey(catalogueId, creneauId) { return `${catalogueId}:${creneauId}`; }
module.exports = { parseSlot, initializeBookings, reservationScope, canAccessReservation, bookingKey };
