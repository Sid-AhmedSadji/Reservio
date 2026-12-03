const { parseSlot } = require('../../../../shared/slots');
const { ownFilter, canAccessReservation } = require('../../../../shared/ownership');
async function initializeBookings(database) {
    await database.collection('reservations').createIndex({ bookingKey: 1 }, { name: 'unique_booking_slot', unique: true, partialFilterExpression: { bookingKey: { $type: 'string' } } });
}
const reservationScope = async req => ownFilter(req);
const bookingKey = (catalogueId, creneauId) => `${catalogueId}:${creneauId}`;
module.exports = { parseSlot, initializeBookings, reservationScope, canAccessReservation, bookingKey };
