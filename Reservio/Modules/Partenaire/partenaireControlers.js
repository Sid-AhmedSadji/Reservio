const { randomBytes } = require('node:crypto');
const db = require('../db');
const { SESSION_MS, credentials, verifyPassword, tokenHash, publicPartner } = require('./partenaireModel');
// Limiteur par IP et par processus ; utiliser un stockage partagé en multi-instance.
const attempts = new Map();
function loginLimit(req, res, next) {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const entry = attempts.get(req.ip) || { count: 0, until: now + 15 * 60 * 1000 };
    attempts.set(req.ip, entry);
    if (++entry.count > 10) return res.status(429).set('Retry-After', String(Math.ceil((entry.until - now) / 1000))).json({ message: 'Trop de tentatives. Réessayez dans 15 minutes.' });
    next();
}
async function connexion(req, res) {
    const input = credentials(req.body);
    const partner = await db.getDb().collection('partenaires').findOne({ email: input.email });
    const valid = await verifyPassword(input.motDePasse, partner?.passwordHash);
    if (!valid || partner.actif !== true || partner.role !== 'partenaire') return res.status(401).json({ message: 'Identifiants incorrects ou compte indisponible.' });
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_MS);
    await db.getDb().collection('sessionsPartenaires').insertOne({ tokenHash: tokenHash(token), partenaireId: partner._id, expiresAt });
    res.set('Cache-Control', 'no-store').json({ token, expiresAt, partenaire: publicPartner(partner) });
}
function session(req, res) {
    res.set('Cache-Control', 'no-store').json({ partenaire: publicPartner(req.partenaire), expiresAt: req.partnerSession.expiresAt });
}
async function deconnexion(req, res) {
    await db.getDb().collection('sessionsPartenaires').deleteOne({ _id: req.partnerSession._id });
    res.status(204).end();
}
module.exports = { connexion, session, deconnexion, loginLimit };
