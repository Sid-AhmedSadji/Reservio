// Run in the gateway image with tests mounted at /app/tests and .env supplied.
// Creates a temporary password-grant client only for local integration tests,
// and removes it and its accounts in finally. Production browser uses PKCE.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const kc = 'http://keycloak:8080/identity';
const api = 'http://gateway:3000/API/V1';
const prefix = 'test-' + randomUUID();
async function request(url, method = 'GET', body, token, expected) {
    const response = await fetch(url, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : body instanceof URLSearchParams ? body.toString() : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    const text = await response.text(); let data; try { data = text ? JSON.parse(text) : null; } catch { data = text.slice(0, 100); }
    if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(data));
    else if (!response.ok) throw Error(`${method} ${new URL(url).pathname}: ${response.status} ${JSON.stringify(data)}`);
    return data;
}
async function until(task, predicate, label, timeout = 90000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { const result = await task(); if (predicate(result)) return result; await wait(1000); }
    throw Error('Timeout: ' + label);
}
async function main() {
    let master, masterUntil = 0;
    const admin = async (route, method, body) => {
        if (Date.now() >= masterUntil) {
            master = await request(kc + '/realms/master/protocol/openid-connect/token', 'POST', new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username: 'bootstrap', password: process.env.KC_BOOTSTRAP_PASSWORD }));
            masterUntil = Date.now() + (master.expires_in - 10) * 1000;
        }
        return request(kc + '/admin/realms/reservio' + route, method, body, master.access_token);
    };
    let clientId; const userIds = [];
    try {
        await admin('/clients', 'POST', { clientId: prefix, publicClient: true, directAccessGrantsEnabled: true, standardFlowEnabled: false, defaultClientScopes: ['basic', 'roles', 'email', 'profile'], protocolMappers: [{ name: 'audience', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper', config: { 'included.custom.audience': 'reservio-api', 'access.token.claim': 'true' } }] });
        [clientId] = (await admin('/clients?clientId=' + prefix)).map(c => c.id);
        const users = {};
        for (const role of ['admin', 'partenaire', 'usager']) {
            const username = `${prefix}-${role}@example.test`, password = randomUUID() + 'Aa1!';
            await admin('/users', 'POST', { username, email: username, firstName: 'Test', lastName: role, emailVerified: true, enabled: true, credentials: [{ type: 'password', value: password, temporary: false }] });
            const [user] = await admin('/users?username=' + encodeURIComponent(username)); userIds.push(user.id);
            await admin(`/users/${user.id}/role-mappings/realm`, 'POST', [await admin('/roles/' + role)]);
            let cachedToken, tokenUntil = 0, refreshing;
            const token = async () => { if (cachedToken && Date.now() < tokenUntil) return cachedToken; return refreshing ||= request(kc + '/realms/reservio/protocol/openid-connect/token', 'POST', new URLSearchParams({ client_id: prefix, grant_type: 'password', username, password })).then(t => { tokenUntil = Date.now() + (t.expires_in - 15) * 1000; cachedToken = t.access_token; return cachedToken; }).finally(() => { refreshing = null; }); };
            users[role] = { id: user.id, token };
        }
        const call = async (role, route, method = 'GET', body, expected) => request(api + route, method, body, role ? await users[role].token() : undefined, expected);
        await call(null, '/reservation', 'GET', undefined, 401);
        await call('usager', '/catalogue', 'POST', { titre: 'interdit' }, 403);
        await call('admin', '/auth/partenaires');
        console.log('PASS JWT, roles, identity adapter');
        let offer = await call('partenaire', '/catalogue', 'POST', { titre: prefix, prix: 30, zone: 'Paris' });
        const slots = [];
        for (let i = 0; i < 3; i++) slots.push(await call('partenaire', `/catalogue/${offer._id}/creneaux`, 'POST', { debut: new Date(Date.now() + (i + 2) * 86400000).toISOString(), fin: new Date(Date.now() + (i + 2) * 86400000 + 3600000).toISOString() }));
        await until(() => call(null, '/catalogue'), rows => rows.some(o => o._id === offer._id && o.creneaux.length === 3), 'projection catalogue');
        console.log('PASS outbox partners -> Kafka -> Elasticsearch');
        const body = slot => ({ catalogueId: offer._id, creneauId: slot._id, nom: 'Test voyageur', nombrePersonnes: 1 });
        const results = await Promise.all(Array.from({ length: 5 }, () => call('usager', '/reservation', 'POST', body(slots[0])).then(value => ({ value })).catch(error => ({ error }))));
        assert.equal(results.filter(r => r.value).length, 1);
        const booking = results.find(r => r.value).value;
        console.log('PASS concurrent booking: one hold');
        const pay = { reservationId: booking._id, montant: booking.montant, scenario: 'accepte' };
        await Promise.all([call('usager', '/paiement', 'POST', pay, 202), call('usager', '/paiement', 'POST', pay, 202)]);
        await until(() => call('usager', `/reservation/${booking._id}/saga`), s => s.state === 'CONFIRMED', 'success saga');
        assert.equal((await call('usager', '/paiement')).filter(p => p._id === booking._id && p.statut === 'accepte').length, 1);
        await until(() => call('admin', '/notification'), rows => rows.some(n => n.reservationId === booking._id), 'notification');
        console.log('PASS Temporal saga, idempotent debit, notifications');
        await call('partenaire', `/catalogue/${offer._id}`, 'PATCH', { confirmationSimulation: 'refuse' });
        const refused = await call('usager', '/reservation', 'POST', body(slots[1]));
        await call('usager', '/paiement', 'POST', { reservationId: refused._id, montant: refused.montant }, 202);
        const compensated = await until(() => call('usager', `/reservation/${refused._id}/saga`), s => s.state === 'CANCELLED', 'compensation');
        assert.ok(compensated.history.some(h => h.state === 'REFUND_PENDING'));
        assert.equal((await call('usager', '/paiement')).find(p => p._id === refused._id).statut, 'rembourse');
        await call('usager', '/reservation', 'POST', body(slots[1]), 201);
        console.log('PASS partner refusal -> refund -> slot released');
        await call('partenaire', `/reservation/${booking._id}`, 'PATCH', { status: 'annulee' });
        await until(() => call('usager', `/reservation/${booking._id}/saga`), s => s.state === 'CANCELLED', 'cancellation');
        console.log('PASS cancellation after confirmation');
        if (process.env.INJECT_FAILURES === '1') {
            const fs = require('node:fs');
            await call('partenaire', `/catalogue/${offer._id}`, 'PATCH', { confirmationSimulation: 'accepte' });
            const recovery = await call('usager', '/reservation', 'POST', body(slots[2]));
            console.log('FAULT_STOP');
            await until(async () => fs.existsSync('/control/stopped'), Boolean, 'services stopped');
            await call('usager', '/paiement', 'POST', { reservationId: recovery._id, montant: recovery.montant }, 202);
            await until(() => call('usager', `/reservation/${recovery._id}/saga`), s => s.state === 'DEBIT_PENDING', 'payment pending while offline');
            await wait(3000);
            assert.equal((await call('usager', `/reservation/${recovery._id}`)).status, 'en_attente');
            assert.ok((await call(null, '/catalogue')).length);
            console.log('FAULT_RESTART');
            await until(async () => fs.existsSync('/control/restarted'), Boolean, 'services restarted');
            await until(() => call('usager', `/reservation/${recovery._id}/saga`).catch(() => ({})), s => s.state === 'CONFIRMED', 'durable recovery', 120000);
            await until(() => call('admin', '/notification').catch(() => []), rows => rows.some(n => n.reservationId === recovery._id), 'notification recovery');
            assert.equal((await call('usager', '/paiement')).filter(p => p._id === recovery._id).length, 1);
            console.log('PASS payment and notification outage, reservation worker restart, one Kafka broker offline');
        }
        await call('partenaire', `/catalogue/${offer._id}`, 'DELETE');
        const publicConfig = await request('http://edge:8080/API/V1/auth/config');
        assert.equal(publicConfig.mode, 'oidc');
        const login = new URL('http://edge:8080/identity/realms/reservio/protocol/openid-connect/auth');
        login.search = new URLSearchParams({ client_id: 'reservio-web', redirect_uri: 'http://localhost:8080/',
            response_type: 'code', scope: 'openid', code_challenge: '0123456789012345678901234567890123456789012', code_challenge_method: 'S256' });
        const loginPage = await fetch(login);
        assert.equal(loginPage.status, 200);
        assert.match(await loginPage.text(), /kc-form-login/);
        await request('http://edge:8080/identity/admin/', 'GET', undefined, undefined, 404);
        await request('http://edge:8080/API/V1/catalogue?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E', 'GET', undefined, undefined, 403);
        await request('http://partners:3000/internal/offers', 'GET', undefined, undefined, 401);
        console.log('PASS HTTP public entry, private admin blocked');
    } finally {
        for (const id of userIds) await admin('/users/' + id, 'DELETE').catch(() => {});
        if (clientId) await admin('/clients/' + clientId, 'DELETE');
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
