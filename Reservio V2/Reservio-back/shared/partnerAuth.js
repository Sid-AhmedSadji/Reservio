const { requireUser } = require('./authMiddleware');
function requirePartner(req, res, next) {
    const check = () => {
        if (req.utilisateur.role !== 'partenaire') return res.status(403).json({ message: 'Cette action est réservée aux partenaires.' });
        req.partenaire = req.utilisateur;
        next();
    };
    return req.utilisateur ? check() : requireUser(req, res, check);
}
function requirePartnerForStatus(req, res, next) {
    return Object.hasOwn(req.body || {}, 'status') ? requirePartner(req, res, next) : next();
}
module.exports = { requirePartner, requirePartnerForStatus };
