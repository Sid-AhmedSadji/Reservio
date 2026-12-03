const db = require('../db');
const { tokenHash } = require('./partenaireModel');
async function requirePartner(req, res, next) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
    if (!token) return res.status(401).json({ message: 'Connectez-vous avec un compte partenaire.' });
    const session = await db.getDb().collection('sessionsPartenaires').findOne({ tokenHash: tokenHash(token) });
    if (!session || new Date(session.expiresAt) <= new Date()) return res.status(401).json({ message: 'Session expirée ou invalide. Reconnectez-vous.' });
    const partenaire = await db.getDb().collection('partenaires').findOne({ _id: session.partenaireId });
    if (!partenaire || partenaire.actif !== true || partenaire.role !== 'partenaire') return res.status(403).json({ message: 'Cette action est réservée aux partenaires actifs.' });
    req.partenaire = partenaire;
    req.partnerSession = session;
    next();
}
function requirePartnerForStatus(req, res, next) {
    if (Object.hasOwn(req.body || {}, 'status')) return requirePartner(req, res, next);
    next();
}
module.exports = { requirePartner, requirePartnerForStatus };
