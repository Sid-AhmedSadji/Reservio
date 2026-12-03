const { spawn } = require('node:child_process');
const { existsSync, mkdirSync } = require('node:fs');
const path = require('node:path');

async function main() {
    const root = path.resolve(__dirname, '..');
    const profile = process.argv[2] || 'smoke';
    if (!['smoke', 'load', 'isolated'].includes(profile)) throw new Error('Profil attendu : smoke, load ou isolated.');
    const results = path.join(root, 'tests', 'k6', 'results');
    mkdirSync(results, { recursive: true });
    const installed = path.join(process.env.ProgramFiles || 'C:/Program Files', 'k6', 'k6.exe');
    const executable = process.env.K6_BIN || (existsSync(installed) ? installed : 'k6');
    const env = { ...process.env, ISOLATED: String(profile === 'isolated'), RESULT_LATEST: path.join(results, 'latest'), PROFILE: profile === 'isolated' ? 'smoke' : profile,
        RESULT_PREFIX: path.join(results, `${new Date().toISOString().replace(/[:.]/g, '-')}-${profile}`) };
    let mongo, server, db;
    try {
        if (profile === 'isolated') {
            // Charger la configuration avant de la remplacer par la base de test.
            // app.listen ne lance ni initialisation de comptes ni worker e-mail.
            const { app } = require('../server');
            const { MongoMemoryServer } = require('mongodb-memory-server');
            mongo = await MongoMemoryServer.create();
            process.env.MONGODB_URI = mongo.getUri();
            process.env.MONGODB_DB_NAME = 'reservio_k6';
            db = require('../Modules/db');
            await db.connectToMongoDB();
            await db.getDb().collection('catalogues').insertMany(Array.from({ length: 1000 }, (_, i) => ({
                titre: `Restaurant ${i}`, zone: i % 2 ? 'Lyon' : 'Paris',
                description: 'Offre de test k6', prix: 25, archive: i % 10 === 0,
            })));
            server = app.listen(0, '127.0.0.1');
            await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
            env.BASE_URL = `http://127.0.0.1:${server.address().port}`;
            env.SEARCH_Q = 'Restaurant'; env.SEARCH_ZONE = 'Paris';
            console.log('Test isolé : 1 000 offres synthétiques, MongoDB temporaire.');
        }
        const code = await new Promise((resolve, reject) => {
            const child = spawn(executable, ['run', '--quiet', path.join(root, 'tests/k6/catalogue.js')], { env, stdio: 'inherit' });
            child.once('error', error => reject(error.code === 'ENOENT' ? new Error('k6 introuvable. Installer avec winget install --id GrafanaLabs.k6 --exact --source winget, ou définir K6_BIN.') : error));
            child.once('exit', code => resolve(code === null ? 1 : code));
        });
        console.log(`Rapport à ouvrir : ${path.join(results, 'latest.html')}`);
        console.log(`Archives : ${env.RESULT_PREFIX}.{html,txt,json}`);
        process.exitCode = code;
    } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        if (db) await require('../Modules/Catalogue/catalogueCache').close();
        if (db) await db.disconnectFromMongoDB();
        if (mongo) await mongo.stop();
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
