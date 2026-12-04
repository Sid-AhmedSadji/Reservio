const { appFor, listen, fail } = require('../../shared/http');
const { authenticate, roles } = require('../../shared/auth');
const { jsonFetch } = require('../../shared/resilience');
const base = process.env.KEYCLOAK_INTERNAL_URL || 'http://keycloak:8080/identity';
const realm = 'reservio';
let cached;
async function adminToken() {
    if (cached?.until > Date.now()) return cached.token;
    const data = await jsonFetch(`${base}/realms/${realm}/protocol/openid-connect/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: 'reservio-admin', client_secret: process.env.KC_SERVICE_SECRET }),
    });
    cached = { token: data.access_token, until: Date.now() + (data.expires_in - 10) * 1000 }; return cached.token;
}
async function admin(route, method = 'GET', body) {
    return jsonFetch(`${base}/admin/realms/${realm}${route}`, { method,
        headers: { Authorization: `Bearer ${await adminToken()}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body) });
}
async function account(user) {
    const assigned = await admin(`/users/${user.id}/role-mappings/realm/composite`);
    const role = ['admin', 'partenaire', 'usager'].find(r => assigned.some(a => a.name === r));
    return { _id: user.id, nom: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username, email: user.email, role, actif: user.enabled };
}
async function main() {
    const app = appFor('identity', () => jsonFetch(`${base}/realms/${realm}/.well-known/openid-configuration`));
    app.get('/API/V2/auth/config', (req, res) => res.json({ mode: 'oidc', url: process.env.OIDC_PUBLIC_URL, realm, clientId: 'reservio-web' }));
    app.get('/API/V2/auth/installation', (req, res) => res.json({ necessaire: false, configuree: true, mode: 'oidc' }));
    app.get('/internal/accounts/:id', async (req, res) => {
        try { res.json(await account(await admin(`/users/${encodeURIComponent(req.params.id)}`))); }
        catch (error) { if (error.status === 404) return res.json(null); throw error; }
    });
    app.use('/API/V2/auth', authenticate);
    app.get('/API/V2/auth/session', (req, res) => res.set('Cache-Control', 'no-store').json({ utilisateur: req.utilisateur, expiresAt: req.expiresAt }));
    app.post('/API/V2/auth/deconnexion', (req, res) => res.status(204).end());
    for (const [route, role] of [['usagers', 'usager'], ['partenaires', 'partenaire'], ['comptes', null]]) {
        app.get(`/API/V2/auth/${route}`, roles(...(route === 'usagers' ? ['admin', 'partenaire'] : ['admin'])), async (req, res) => {
            const users = await admin('/users?max=1000');
            const rows = [];
            for (const user of users.filter(u => !u.username.startsWith('service-account-'))) rows.push(await account(user));
            res.json(rows.filter(u => u.role && (!role || u.role === role && u.actif)));
        });
    }
    app.post('/API/V2/auth/comptes', roles('admin'), async (req, res) => {
        const { nom, email, motDePasse, role } = req.body;
        if (typeof nom !== 'string' || !nom.trim() || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof motDePasse !== 'string' || motDePasse.length < 12 || !['admin', 'partenaire', 'usager'].includes(role)) fail(400, 'Nom, e-mail, mot de passe de 12 caractères et rôle obligatoires.');
        const roleData = await admin(`/roles/${role}`);
        const [firstName, ...lastName] = nom.trim().split(/\s+/);
        await admin('/users', 'POST', { username: email.toLowerCase(), email: email.toLowerCase(), firstName, lastName: lastName.join(' '), enabled: false, emailVerified: true,
            credentials: [{ type: 'password', value: motDePasse, temporary: false }] });
        const [created] = await admin(`/users?username=${encodeURIComponent(email.toLowerCase())}&exact=true`);
        try {
            await admin(`/users/${created.id}/role-mappings/realm`, 'POST', [roleData]);
            const result = await account({ ...created, enabled: true });
            await admin(`/users/${created.id}`, 'PUT', { enabled: true });
            res.status(201).json(result);
        } catch (error) {
            await admin(`/users/${created.id}`, 'DELETE').catch(cleanupError => console.error('Incomplete account cleanup failed:', created.id, cleanupError.status));
            throw error;
        }
    });
    app.patch('/API/V2/auth/comptes/:id', roles('admin'), async (req, res) => {
        const user = await admin(`/users/${encodeURIComponent(req.params.id)}`);
        if (user.serviceAccountClientId || user.username?.startsWith('service-account-')) fail(403, 'Compte technique protégé.');
        const current = await account(user);
        if (current.role === 'admin' || Object.hasOwn(req.body, 'role')) fail(403, 'Administrateur et rôle protégés.');
        if (typeof req.body.actif !== 'boolean') fail(400, 'Champ actif obligatoire.');
        await admin(`/users/${user.id}`, 'PUT', { enabled: req.body.actif });
        if (!req.body.actif) await admin(`/users/${user.id}/logout`, 'POST');
        res.json({ ...current, actif: req.body.actif });
    });
    app.delete('/API/V2/auth/comptes/:id', roles('admin'), async (req, res) => {
        const id = encodeURIComponent(req.params.id);
        const user = await admin(`/users/${id}`);
        if (user.serviceAccountClientId || user.username?.startsWith('service-account-')) fail(403, 'Compte technique protégé.');
        const current = await account(user);
        if (current.role === 'admin' || user.id === req.utilisateur._id) fail(403, 'Compte administrateur protégé.');
        await admin(`/users/${id}`, 'DELETE');
        res.status(204).end();
    });
    await listen(app);
}
module.exports = { main };
