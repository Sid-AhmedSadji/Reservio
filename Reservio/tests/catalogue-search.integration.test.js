const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoClient } = require('mongodb');
const { MongoMemoryServer } = require('mongodb-memory-server');
const db = require('../Modules/db');
const { getCatalogue } = require('../Modules/Catalogue/catalogueControlers');

test('recherche du catalogue dans MongoDB : critères combinés, texte littéral et archives', { timeout: 180000 }, async t => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    try {
        await client.connect();
        const database = client.db('search_test');
        t.mock.method(db, 'getDb', () => database);
        await database.collection('catalogues').insertMany([
            { titre: 'Restaurant A', zone: 'Paris', description: 'Cuisine italienne' },
            { titre: 'Restaurant B', zone: 'Lyon' },
            { titre: 'Restaurant fermé', zone: 'Paris', archive: true },
            { titre: 'Atelier C++ (débutant)', zone: 'Paris' },
        ]);
        const search = async query => {
            let result;
            await getCatalogue({ query }, { set() {}, json: rows => { result = rows; } });
            return result.map(row => row.titre);
        };
        assert.deepEqual(await search({ q: ' RESTAURANT ', zone: 'paris' }), ['Restaurant A']);
        assert.deepEqual(await search({ q: 'italienne' }), ['Restaurant A']);
        assert.deepEqual(await search({ q: 'C++ (débutant)' }), ['Atelier C++ (débutant)']);
        assert.deepEqual(await search({ q: '.*' }), []);
        assert.deepEqual(await search({ zone: 'lyon' }), ['Restaurant B']);
        assert.deepEqual(await search({ q: 'absent' }), []);
        assert.equal((await search({ q: ' ', zone: '' })).length, 3);
        for (const query of [{ q: ['a', 'b'] }, { zone: { $ne: '' } }, { q: 'x'.repeat(201) }]) {
            await assert.rejects(search(query), { status: 400 });
        }
    } finally {
        await require('../Modules/Catalogue/catalogueCache').close();
        await client.close();
        await mongo.stop();
    }
});
