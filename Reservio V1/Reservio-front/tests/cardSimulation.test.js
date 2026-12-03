import test from 'node:test';
import assert from 'node:assert/strict';
import { TEST_CARDS, validateTestCard, buildSimulatedPayment, paymentAmount } from '../src/Modules/Paiement/cardSimulation.js';
const now = new Date('2026-12-02T10:00:00Z');
const reservation = { _id: 'reservation', catalogueId: 'offre', expiresAt: '2026-12-02T10:15:00Z' };
const catalogue = [{ _id: 'offre', titre: 'Atelier', prix: 19.99 }];
const card = { holder: 'Camille Test', number: TEST_CARDS[0].number, expiry: '12/27', cvc: '123' };

test('le paiement conserve le prix réservé après modification ou archivage du catalogue', () => {
    const booked = { ...reservation, montant: 2500 };
    assert.equal(paymentAmount(booked, catalogue), 2500);
    assert.equal(paymentAmount(booked, []), 2500);
    assert.equal(buildSimulatedPayment(booked, [], [], card, now).montant, 2500);
});

test('simulation : les champs de carte ne sont jamais inclus dans la requête', () => {
    const payload = buildSimulatedPayment(reservation, catalogue, [], card, now);
    assert.deepEqual(payload, { reservationId: 'reservation', titre: 'Atelier', montant: 1999, devise: 'EUR', scenario: 'accepte', date: now.toISOString() });
    for (const value of [card.number, card.holder, card.cvc, card.expiry]) assert.equal(JSON.stringify(payload).includes(value), false);
    for (const testCard of TEST_CARDS) assert.equal(validateTestCard({ ...card, number: testCard.number }, now), testCard.scenario);
});

test('simulation : seules les cartes de test valides sont acceptées', () => {
    assert.throws(() => validateTestCard({ ...card, number: '1111 2222 3333 4444' }, now), /test/);
    assert.throws(() => validateTestCard({ ...card, holder: ' ' }, now), /titulaire/);
    assert.throws(() => validateTestCard({ ...card, expiry: '13/27' }, now), /date/);
    assert.throws(() => validateTestCard({ ...card, expiry: '11/26' }, now), /date/);
    assert.equal(validateTestCard({ ...card, expiry: '12/26' }, now), 'accepte');
    assert.throws(() => validateTestCard({ ...card, cvc: '12' }, now), /cryptogramme/);
});

test('simulation : prix du catalogue et échéance vérifiés avant le paiement', () => {
    assert.equal(paymentAmount(reservation, catalogue), 1999);
    assert.equal(paymentAmount(reservation, []), null);
    assert.equal(paymentAmount(reservation, [{ _id: 'offre', prix: -1 }]), null);
    assert.throws(() => buildSimulatedPayment(undefined, catalogue, [], card, now), /introuvable/);
    assert.throws(() => buildSimulatedPayment(reservation, [], [], card, now), /prix/);
    assert.throws(() => buildSimulatedPayment(reservation, catalogue, [], card, new Date('2026-12-02T10:15:00Z')), /écoulé/);
    assert.throws(() => buildSimulatedPayment({ ...reservation, paidAt: now }, catalogue, [], card, now), /déjà payée/);
    assert.throws(() => buildSimulatedPayment({ ...reservation, status: 'annulee' }, catalogue, [], card, now), /annulée/);
    assert.throws(() => buildSimulatedPayment(reservation, catalogue, [{ reservationId: 'reservation', statut: 'accepte' }], card, now), /déjà payée/);
});
