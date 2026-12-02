const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { connectToMongoDB, getDb, disconnectFromMongoDB } = require('../Modules/db');

test('Connexion réelle à MongoDB et ping', { timeout: 20000 }, async () => {
    const envPath = path.join(__dirname, '..', '.env');
    if (existsSync(envPath)) process.loadEnvFile(envPath);

    assert.ok(process.env.MONGODB_URI, 'Ajoute MONGODB_URI dans ton fichier .env ou dans ton environnement.');

    try {
        await connectToMongoDB();
        const result = await getDb().command({ ping: 1 }, { timeoutMS: 5000 });
        assert.equal(result.ok, 1, 'MongoDB doit répondre au ping.');
    } finally {
        await disconnectFromMongoDB();
    }
});
