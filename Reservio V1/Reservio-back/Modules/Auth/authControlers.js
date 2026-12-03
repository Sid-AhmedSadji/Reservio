const { randomBytes, timingSafeEqual } = require('node:crypto');
const { ObjectId } = require('mongodb');
const db = require('../db');
const { SESSION_MS, credentials, hashPassword, verifyPassword, tokenHash, publicPartner } = require('../Partenaire/partenaireModel');
const { ROLES } = require('./authMiddleware');
// Collection historique conservée pour que les partenaires existants gardent leur compte.
const accounts = () => db.getDb().collection('partenaires');
const publicAccount = account => ({ ...publicPartner(account), actif: account.actif });
function accountInput(body, role) {
    const input = credentials(body || {});
    const nom = typeof body?.nom === 'string' ? body.nom.trim() : '';
    if (!nom || nom.length > 120 || input.motDePasse.length < 12) throw Object.assign(new Error('Nom obligatoire et mot de passe de 12 caractères minimum.'), { status: 400 });
    return { ...input, nom, role };
}
async function insertAccount(body, role, extra = {}) {
    const input = accountInput(body, role);
    const account = { nom: input.nom, email: input.email, role, actif: true, passwordHash: await hashPassword(input.motDePasse), createdAt: new Date(), ...extra };
    const { insertedId } = await accounts().insertOne(account);
    return { ...account, _id: insertedId };
}
async function startSession(account, res, status = 200) {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_MS);
    await db.getDb().collection('sessionsPartenaires').insertOne({ tokenHash: tokenHash(token), partenaireId: account._id, expiresAt });
    res.status(status).set('Cache-Control', 'no-store').json({ token, expiresAt, utilisateur: publicAccount(account) });
}
async function connexion(req, res) {
    const input = credentials(req.body || {});
    const account = await accounts().findOne({ email: input.email });
    const valid = await verifyPassword(input.motDePasse, account?.passwordHash);
    if (!valid || !account.actif || !ROLES.includes(account.role)) return res.status(401).json({ message: 'Identifiants incorrects ou compte indisponible.' });
    await startSession(account, res);
}
async function inscription(req, res) {
    if (req.body?.role && req.body.role !== 'usager') return res.status(403).json({ message: 'L’inscription publique est réservée aux usagers.' });
    try { await startSession(await insertAccount(req.body, 'usager'), res, 201); }
    catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'Cet e-mail est déjà utilisé.' }); throw error; }
}
function session(req, res) { res.set('Cache-Control', 'no-store').json({ utilisateur: publicAccount(req.utilisateur), expiresAt: req.partnerSession.expiresAt }); }
async function deconnexion(req, res) {
    await db.getDb().collection('sessionsPartenaires').deleteOne({ _id: req.partnerSession._id });
    res.status(204).end();
}
async function installation(req, res) {
    const exists = await accounts().findOne({ role: 'admin' });
    res.set('Cache-Control', 'no-store').json({ necessaire: !exists, configuree: (process.env.ADMIN_SETUP_TOKEN || '').length >= 32 });
}
async function initialAdmin(req, res) {
    const expected = process.env.ADMIN_SETUP_TOKEN || '';
    const provided = typeof req.body?.codeInstallation === 'string' ? req.body.codeInstallation : '';
    if (expected.length < 32) return res.status(503).json({ message: 'Configurer ADMIN_SETUP_TOKEN (32 caractères minimum) sur le serveur.' });
    const a = Buffer.from(expected), b = Buffer.from(provided);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(403).json({ message: 'Code d’installation incorrect.' });
    if (await accounts().findOne({ role: 'admin' })) return res.status(409).json({ message: 'L’installation est déjà terminée.' });
    try {
        // Index unique : deux installations simultanées ne peuvent pas créer deux premiers admins.
        const account = await insertAccount(req.body, 'admin', { bootstrapKey: 'initial-admin' });
        await startSession(account, res, 201);
    } catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'Installation déjà effectuée ou e-mail déjà utilisé.' }); throw error; }
}
async function listAccounts(req, res) { res.set('Cache-Control', 'no-store').json((await accounts().find().toArray()).map(publicAccount)); }
async function listUsers(req, res) {
    const users = await accounts().find({ role: 'usager', actif: true }).toArray();
    res.json(users.map(({ _id, nom, email }) => ({ _id, nom, email })));
}
async function createAccount(req, res) {
    if (!ROLES.includes(req.body?.role)) return res.status(400).json({ message: 'Rôle invalide.' });
    try { res.status(201).json(publicAccount(await insertAccount(req.body, req.body.role))); }
    catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'Cet e-mail est déjà utilisé.' }); throw error; }
}
async function updateAccount(req, res) {
    if (Object.hasOwn(req.body || {}, 'role')) return res.status(403).json({ message: 'La modification des rôles n’est pas autorisée.' });
    if (typeof req.body?.actif !== 'boolean') return res.status(400).json({ message: 'Le champ actif doit être un booléen.' });
    // Les comptes administrateurs ne sont pas désactivables ici : pas de perte du dernier admin.
    const account = await accounts().findOneAndUpdate({ _id: new ObjectId(req.params.id), role: { $ne: 'admin' } }, { $set: { actif: req.body.actif } }, { returnDocument: 'after' });
    if (!account) return res.status(404).json({ message: 'Compte introuvable ou administrateur protégé.' });
    if (!account.actif) await db.getDb().collection('sessionsPartenaires').deleteMany({ partenaireId: account._id });
    res.json(publicAccount(account));
}
async function listPartners(req, res) {
    const partners = await accounts().find({ role: 'partenaire', actif: true }).toArray();
    res.json(partners.map(({ _id, nom }) => ({ _id, nom })));
}
module.exports = { connexion, inscription, session, deconnexion, installation, initialAdmin, listAccounts, listUsers, listPartners, createAccount, updateAccount };
