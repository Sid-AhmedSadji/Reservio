// Update an existing realm without deleting accounts or database volumes.
const { spawnSync } = require('node:child_process');
process.chdir(require('node:path').join(__dirname, '..'));
function run(args) {
    const result = spawnSync('docker', ['compose', 'exec', '-T', 'keycloak', ...args], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr || 'Configuration Keycloak impossible.');
    return result.stdout;
}
const config = '/tmp/reservio-http.config';
const kcadm = (...args) => run(['/opt/keycloak/bin/kcadm.sh', ...args, '--config', config]);
async function main() {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
        try {
            run(['sh', '-c', '/opt/keycloak/bin/kcadm.sh config credentials --config /tmp/reservio-http.config --server http://localhost:8080/identity --realm master --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"']);
            ready = true; break;
        } catch { await new Promise(resolve => setTimeout(resolve, 2000)); }
    }
    if (!ready) throw new Error('Keycloak indisponible : relancer node scripts/configure-http.js apres son demarrage.');
    try {
        // Existing realms are not overwritten by startup imports.
        kcadm('add-roles', '-r', 'reservio', '--uusername', 'service-account-reservio-admin',
            '--cclientid', 'realm-management', '--rolename', 'view-realm');
        kcadm('update', 'realms/reservio', '-s', 'sslRequired=none', '-s', 'bruteForceProtected=true', '-s', 'passwordPolicy=length(12)', '-s', 'accessTokenLifespan=60');
        const clients = JSON.parse(kcadm('get', 'clients', '-r', 'reservio', '-q', 'clientId=reservio-web'));
        if (clients.length !== 1) throw new Error('Client reservio-web introuvable.');
        kcadm('update', 'clients/' + clients[0].id, '-r', 'reservio',
            '-s', 'directAccessGrantsEnabled=false', '-s', 'attributes."pkce.code.challenge.method"=S256',
            '-s', 'redirectUris=["http://localhost:8080/*"]', '-s', 'webOrigins=["http://localhost:8080"]',
            '-s', 'attributes."post.logout.redirect.uris"=http://localhost:8080/*');
        console.log('Keycloak configure pour http://localhost:8080 (comptes conserves).');
    } finally { run(['rm', '-f', config]); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
