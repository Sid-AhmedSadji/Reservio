const { rpc } = require('./rpc');
const ROLES = ['admin', 'partenaire', 'usager'];

async function requireUser(req, res, next) {
    const authorization = req.get('Authorization') || '';
    if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return res.status(401).json({ message: 'Connexion obligatoire.' });
    const { utilisateur } = await rpc('identity', '/session', { authorization });
    req.utilisateur = utilisateur;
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
