const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const target = path.join(__dirname, '..', '.env');
if (existsSync(target)) {
    console.log('.env existe déjà : aucune valeur modifiée.');
} else {
    let content = readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
    for (const key of ['INTERNAL_API_TOKEN', 'ADMIN_SETUP_TOKEN', 'MONGO_ROOT_PASSWORD', 'IDENTITY_DB_PASSWORD', 'CATALOGUE_DB_PASSWORD', 'RESERVATIONS_DB_PASSWORD', 'PAYMENTS_DB_PASSWORD', 'NOTIFICATIONS_DB_PASSWORD']) {
        content = content.replace(new RegExp(`^${key}=$`, 'm'), `${key}=${randomBytes(32).toString('hex')}`);
    }
    writeFileSync(target, content, { flag: 'wx', mode: 0o600 });
    console.log('.env créé. Le code de première installation est la valeur ADMIN_SETUP_TOKEN dans ce fichier.');
}
