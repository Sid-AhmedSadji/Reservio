import test from 'node:test';
import assert from 'node:assert/strict';
import { homeFor, pagesFor, moduleFor } from '../src/Modules/Auth/permissions.js';
import reservation from '../src/Modules/Reservation/index.js';
import { request, mutateDemo } from '../src/shared/api.js';
import { saveToken, getToken } from '../src/Modules/Auth/session.js';

test('redirection et droits des trois espaces', () => {
    assert.equal(homeFor('admin'), 'administration');
    assert.equal(homeFor('partenaire'), 'reservation');
    assert.equal(homeFor('usager'), 'espace-usager');
    assert.deepEqual(pagesFor(undefined), ['connexion']);
    assert.equal(pagesFor('usager').includes('administration'), false);
    assert.equal(pagesFor('partenaire').includes('administration'), false);
    assert.equal(moduleFor(reservation, { role: 'usager' }).readonly, true);
    assert.equal(moduleFor(reservation, { role: 'admin' }).canCreate, false);
    assert.equal(moduleFor(reservation, { role: 'admin' }).fields.some(field => field.name === 'status'), false);
    assert.equal(moduleFor(reservation, { role: 'partenaire' }).fields.some(field => field.name === 'status'), true);
});

test('un refus de rôle conserve la session, une session invalide est effacée', async t => {
    const storage = new Map();
    globalThis.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
    globalThis.window = new EventTarget();
    saveToken('test-token');
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        return { status: 403, ok: false, json: async () => ({ message: 'Rôle interdit' }) };
    });
    await assert.rejects(request('auth/comptes'), { status: 403 });
    assert.equal(getToken(), 'test-token');
    t.mock.method(globalThis, 'fetch', async () => ({ status: 401, ok: false, json: async () => ({ message: 'Session expirée' }) }));
    await assert.rejects(request('auth/session'), { status: 401 });
    assert.equal(getToken(), undefined);
});

test('démonstration : un usager ne paie que ses réservations et un admin ne crée pas de réservation', () => {
    const storage = new Map();
    globalThis.localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
    const partner = { _id: 'partner', role: 'partenaire' };
    const user = { _id: 'user', role: 'usager' };
    assert.throws(() => mutateDemo('reservation', 'POST', { nom: 'Client' }, undefined, { role: 'admin' }), /partenaire/);
    const own = mutateDemo('reservation', 'POST', { nom: 'Client', usagerId: user._id }, undefined, partner);
    const other = mutateDemo('reservation', 'POST', { nom: 'Autre', usagerId: 'other' }, undefined, partner);
    assert.throws(() => mutateDemo('paiement', 'POST', { montant: 1500, reservationId: other._id }, undefined, user), /introuvable/);
    assert.throws(() => mutateDemo('reservation', 'DELETE', undefined, own._id, user), /autorisée/);
    const payment = mutateDemo('paiement', 'POST', { montant: 1500, reservationId: own._id, usagerId: 'other' }, undefined, user);
    assert.equal(payment.usagerId, user._id);
});
