const auth = require('./authMiddleware');

function resourceAccess(resource) {
    return (req, res, next) => {
        if (resource === 'catalogue' && ['GET', 'HEAD'].includes(req.method)) return next();
        return auth.requireUser(req, res, () => {
            const role = req.utilisateur.role;
            if (role !== 'usager') return next();
            const read = ['GET', 'HEAD'].includes(req.method);
            if (['reservation', 'paiement'].includes(resource) && read) return next();
            if (['reservation', 'paiement'].includes(resource) && req.method === 'POST') return next();
            return res.status(403).json({ message: 'Cette action est réservée à l’espace de gestion.' });
        });
    };
}
module.exports = { resourceAccess };
