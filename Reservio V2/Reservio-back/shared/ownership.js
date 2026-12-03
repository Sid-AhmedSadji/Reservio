const { ownFilter, isOwn } = require('./authMiddleware');
const canAccessReservation = async (req, reservation) => isOwn(req, reservation);
module.exports = { ownFilter, isOwn, canAccessReservation };
