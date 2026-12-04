const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
process.chdir(path.join(__dirname, '..'));
let content = fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '';
const env = Object.fromEntries(content.split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
if (!env.MONGODB_URI) throw new Error('Renseigner MONGODB_URI avec la connexion MongoDB Atlas dans .env.');
if (!env.MONGODB_DB_NAME) { env.MONGODB_DB_NAME = 'reservio_v2'; content += `\nMONGODB_DB_NAME=${env.MONGODB_DB_NAME}`; }
for (const key of ['INTERNAL_API_TOKEN', 'KC_SERVICE_SECRET', 'KC_BOOTSTRAP_PASSWORD', 'RESERVIO_ADMIN_PASSWORD', 'GRAFANA_ADMIN_PASSWORD']) {
    if (!env[key]) { env[key] = randomBytes(24).toString('hex'); content += `\n${key}=${env[key]}`; }
}
if (!env.RESERVIO_ADMIN_EMAIL) { env.RESERVIO_ADMIN_EMAIL = 'admin@reservio.local'; content += `\nRESERVIO_ADMIN_EMAIL=${env.RESERVIO_ADMIN_EMAIL}`; }
fs.writeFileSync('.env', content.trim() + '\n');
fs.mkdirSync('.generated', { recursive: true });
const audience = { name: 'reservio-api', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper', config: { 'included.custom.audience': 'reservio-api', 'access.token.claim': 'true', 'id.token.claim': 'false' } };
const realm = { realm: 'reservio', enabled: true, registrationAllowed: true, registrationEmailAsUsername: true, loginWithEmailAllowed: true, duplicateEmailsAllowed: false,
    accessTokenLifespan: 60, sslRequired: 'none', passwordPolicy: 'length(12)', bruteForceProtected: true,
    roles: { realm: ['admin', 'partenaire', 'usager'].map(name => ({ name })) }, defaultRoles: ['usager'],
    clients: [
        { clientId: 'reservio-web', enabled: true, publicClient: true, standardFlowEnabled: true, directAccessGrantsEnabled: false, defaultClientScopes: ['basic', 'roles', 'email', 'profile'],
            redirectUris: ['http://localhost:8080/*'], webOrigins: ['http://localhost:8080'], attributes: { 'pkce.code.challenge.method': 'S256', 'post.logout.redirect.uris': 'http://localhost:8080/*' }, protocolMappers: [audience] },
        { clientId: 'reservio-admin', enabled: true, secret: env.KC_SERVICE_SECRET, serviceAccountsEnabled: true, standardFlowEnabled: false, directAccessGrantsEnabled: false },
    ],
    users: [
        { username: env.RESERVIO_ADMIN_EMAIL, email: env.RESERVIO_ADMIN_EMAIL, firstName: 'Administration', lastName: 'Reservio', enabled: true, emailVerified: true, realmRoles: ['admin'], credentials: [{ type: 'password', value: env.RESERVIO_ADMIN_PASSWORD, temporary: false }] },
        { username: 'service-account-reservio-admin', serviceAccountClientId: 'reservio-admin', enabled: true, clientRoles: { 'realm-management': ['manage-users', 'view-users', 'query-users'] } },
    ] };
fs.writeFileSync('.generated/realm.json', JSON.stringify(realm, null, 2));
console.log('Configuration locale créée. Identifiants dans .env (non affichés). Exécuter ensuite npm run docker:up.');
