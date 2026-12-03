const db = require('../db');
const { tokenHash } = require('../Partenaire/partenaireModel');
const ROLES = ['admin', 'partenaire', 'usager'];

async function requireUser(req, res, next) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
    if (!token) return res.status(401).json({ message: 'Connectez-vous pour accéder à cet espace.' });
    const session = await db.getDb().collection('sessionsPartenaires').findOne({ tokenHash: tokenHash(token) });
    if (!session || !(new Date(session.expiresAt) > new Date())) return res.status(401).json({ message: 'Session expirée ou invalide.' });
    const utilisateur = await db.getDb().collection('partenaires').findOne({ _id: session.partenaireId });
    if (!utilisateur || !utilisateur.actif || !ROLES.includes(utilisateur.role)) return res.status(403).json({ message: 'Compte désactivé ou accès refusé.' });
    req.utilisateur = utilisateur;
    req.partnerSession = session;
    if (utilisateur.role === 'partenaire') req.partenaire = utilisateur;
    next();
}
function allowRoles(...roles) {
    return (req, res, next) => {
        if (!req.utilisateur) return res.status(401).json({ message: 'Connexion obligatoire.' });
        if (!roles.includes(req.utilisateur.role)) return res.status(403).json({ message: 'Votre rôle ne permet pas cette action.' });
        next();
    };
}
const ownFilter = req => req.utilisateur?.role === 'usager' ? { usagerId: req.utilisateur._id } : req.utilisateur?.role === 'partenaire' ? { partenaireId: req.utilisateur._id } : {};
const isOwn = (req, record) => Object.entries(ownFilter(req)).every(([key, value]) => String(record[key]) === String(value));
module.exports = { requireUser, allowRoles, ownFilter, isOwn, ROLES };
