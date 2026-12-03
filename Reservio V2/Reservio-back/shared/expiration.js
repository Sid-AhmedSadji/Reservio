const RESERVATION_TTL_MS = 15 * 60 * 1000;
function expirationDates(now = new Date()) {
    return { createdAt: now, expiresAt: new Date(now.getTime() + RESERVATION_TTL_MS) };
}
function isExpired(reservation, now = new Date()) {
    return !!reservation.expiresAt && new Date(reservation.expiresAt) <= now;
}
module.exports = { RESERVATION_TTL_MS, expirationDates, isExpired };
