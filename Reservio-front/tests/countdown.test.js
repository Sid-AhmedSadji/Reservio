import test from 'node:test';
import assert from 'node:assert/strict';
import { reservationCountdown } from '../src/Modules/Reservation/countdown.js';

const start = Date.parse('2026-12-02T10:00:00Z');
const reservation = { _id: 'reservation', expiresAt: '2026-12-02T10:15:00Z' };

test('décompte depuis la date réelle, y compris après un rechargement ou une pause', () => {
    assert.equal(reservationCountdown(reservation, start).label, '15:00');
    assert.equal(reservationCountdown(reservation, start + 65000).label, '13:55');
    assert.equal(reservationCountdown(reservation, start + 780000).state, 'urgent');
    assert.equal(reservationCountdown(reservation, start + 899999).label, '00:01');
    assert.equal(reservationCountdown(reservation, start + 900000).state, 'expired');
    assert.equal(reservationCountdown(reservation, start + 1200000).seconds, 0);
});

test('seul un paiement accepté arrête le décompte, pas une confirmation manuelle', () => {
    assert.equal(reservationCountdown({ ...reservation, status: 'confirmee' }, start).label, '15:00');
    assert.equal(reservationCountdown({ ...reservation, paidAt: '2026-12-02T10:01:00Z' }, start).state, 'paid');
    assert.equal(reservationCountdown({ ...reservation, paiementAccepte: { statut: 'accepte' } }, start).state, 'paid');
    assert.equal(reservationCountdown(reservation, start, [{ reservationId: reservation._id, statut: 'accepte' }]).state, 'paid');
    assert.equal(reservationCountdown(reservation, start, [{ reservationId: reservation._id, statut: 'refuse' }]).state, 'pending');
    assert.equal(reservationCountdown(reservation, start, [{ reservationId: 'autre', statut: 'accepte' }]).state, 'pending');
});

test('aucun délai inventé pour les anciennes réservations ou les dates invalides', () => {
    assert.equal(reservationCountdown({}, start).label, 'Sans échéance');
    assert.equal(reservationCountdown({ expiresAt: 'invalide' }, start).label, 'Échéance inconnue');
});
