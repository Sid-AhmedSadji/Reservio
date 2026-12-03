const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const { catalogueData } = require('../services/catalogue/Modules/Catalogue/catalogueModel');
const { reservationData } = require('../services/reservations/Modules/Reservation/reservationModel');
const { rechercheData } = require('../services/catalogue/Modules/Recherche/rechercheModel');
const { paiementData, paiementRequest } = require('../services/payments/Modules/Paiement/paiementModel');
const { notificationRequest } = require('../services/notifications/Modules/Notification/notificationModel');

test('modèles : champs autorisés, dates et identifiants protégés', () => {
    assert.deepEqual(catalogueData({ titre: 'Salle', prix: 25, _id: 'fourni', inconnu: 'ignore' }), { titre: 'Salle', prix: 25 });
    assert.deepEqual(catalogueData({}), {});
    assert.deepEqual(catalogueData({ prix: 30 }), { prix: 30 });
    const id = new ObjectId();
    const reservation = reservationData({ nom: 'Client', catalogueId: String(id), id: 'ancien', _id: 'fourni' });
    assert.ok(reservation.catalogueId instanceof ObjectId);
    assert.ok(reservation.catalogueId.equals(id));
    assert.equal(reservation.id, undefined);
    assert.equal(reservation._id, undefined);
    for (const catalogueId of ['invalide', '', null, 12]) {
        assert.throws(() => reservationData({ nom: 'Client', catalogueId }), { status: 400 });
    }
    assert.ok(rechercheData({ date: '2026-12-02' }).date instanceof Date);
    for (const date of ['hier', 123, null]) {
        assert.throws(() => rechercheData({ date }), { status: 400 });
    }
    assert.equal(paiementRequest({ somme: 2500 }).montant, 2500);
    assert.throws(() => paiementRequest({ somme: 2500, montant: 1000 }), { status: 400 });
    assert.deepEqual(paiementData({ montant: 1, somme: 1, statut: 'faux', reservationId: String(id) }, { partial: true }), {});
    assert.throws(() => notificationRequest({ destinataire: 'client@example.com', sujet: 'Test', message: 'Test', reservationId: 'invalide' }), { status: 400 });
});

