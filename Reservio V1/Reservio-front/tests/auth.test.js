import test from 'node:test';
import assert from 'node:assert/strict';
import { homeFor, pagesFor, moduleFor } from '../src/Modules/Auth/permissions.js';
import reservation from '../src/Modules/Reservation/index.js';
import catalogue from '../src/Modules/Catalogue/index.js';
import { managesCatalogue, canBookCatalogue } from '../src/Modules/Catalogue/planning.js';
import { request } from '../src/shared/api.js';
import { saveToken, getToken } from '../src/Modules/Auth/session.js';

test('catalogue : gestion par propriétaire et réservation selon le rôle', () => {
    const offer = { _id: 'offre', partenaireId: 'owner' };
    const owner = { _id: 'owner', role: 'partenaire' };
    const other = { _id: 'other', role: 'partenaire' };
    assert.equal(managesCatalogue(owner, offer), true);
    assert.equal(managesCatalogue(other, offer), false);
    assert.equal(canBookCatalogue(other, offer), false);
    assert.equal(canBookCatalogue(owner, offer), true);
    assert.equal(canBookCatalogue({ role: 'usager' }, offer), true);
    assert.equal(canBookCatalogue({ role: 'admin' }, offer), false);
    assert.equal(canBookCatalogue({ role: 'usager' }, { _id: 'ancien' }), false);
    const module = moduleFor(catalogue, owner);
    assert.equal(module.canManage(offer), true);
    assert.equal(module.canManage({ partenaireId: 'other' }), false);
    assert.equal(module.fields.some(field => field.name === 'partenaireId'), false);
});

test('redirection et droits des trois espaces', () => {
    assert.equal(homeFor('admin'), 'administration');
    assert.equal(homeFor('partenaire'), 'reservation');
    assert.equal(homeFor('usager'), 'espace-usager');
    assert.deepEqual(pagesFor(undefined), ['connexion']);
    assert.equal(pagesFor('usager').includes('administration'), false);
    assert.equal(pagesFor('partenaire').includes('administration'), false);
    assert.equal(moduleFor(reservation, { role: 'usager' }).readonly, true);
    assert.equal(moduleFor(reservation, { role: 'usager' }).canCreate, true);
    assert.equal(moduleFor(reservation, { role: 'usager' }).fields.some(field => ['status', 'usagerId'].includes(field.name)), false);
    assert.equal(moduleFor(reservation, { role: 'usager' }).fields.find(field => field.name === 'catalogueId').required, true);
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
