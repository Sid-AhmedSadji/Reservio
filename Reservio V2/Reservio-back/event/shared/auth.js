const { jsonFetch } = require('./resilience');
let verifier;
async function authenticate(req, res, next) {
    const token = /^Bearer (\S+)$/.exec(req.get('Authorization') || '')?.[1];
    if (!token) return res.status(401).json({ message: 'Connexion obligatoire.' });
    try {
        if (!verifier) {
            const { createRemoteJWKSet, jwtVerify, customFetch } = await import('jose');
            const jwks = createRemoteJWKSet(new URL(process.env.OIDC_JWKS_URL), { timeoutDuration: 3000, [customFetch]: require('./tls').tlsFetch });
            verifier = value => jwtVerify(value, jwks, { issuer: process.env.OIDC_ISSUER, audience: 'reservio-api', algorithms: ['RS256'] });
        }
        const { payload } = await verifier(token);
        if (typeof payload.sub !== 'string' || !payload.sub) return res.status(401).json({ message: 'Identifiant de compte absent du jeton.' });
        const role = ['admin', 'partenaire', 'usager'].find(item => payload.realm_access?.roles?.includes(item));
        if (!role) return res.status(403).json({ message: 'Aucun rôle Réservio autorisé.' });
        req.utilisateur = { _id: payload.sub, nom: payload.name || payload.preferred_username, email: payload.email, role, actif: true };
        req.token = token; req.expiresAt = new Date(payload.exp * 1000).toISOString(); next();
    } catch (error) {
        if (['ERR_JWKS_TIMEOUT'].includes(error.code) || error instanceof TypeError) return res.status(503).json({ message: 'Vérification d’identité indisponible.' });
        res.status(401).json({ message: 'Session expirée ou jeton invalide.' });
    }
}
const roles = (...allowed) => (req, res, next) => allowed.includes(req.utilisateur?.role) ? next() : res.status(403).json({ message: 'Action non autorisée.' });
const owns = (user, row) => user.role === 'admin' || (user.role === 'partenaire' ? row.partenaireId === user._id : row.usagerId === user._id);
function internal(req, res, next) {
    const { timingSafeEqual } = require('node:crypto');
    const a = Buffer.from(req.get('X-Internal-Token') || ''), b = Buffer.from(process.env.INTERNAL_API_TOKEN || '');
    if (b.length < 32 || a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ message: 'Accès interne refusé.' });
    next();
}
const call = (service, route) => jsonFetch(`${process.env[`${service.toUpperCase()}_URL`]}/internal${route}`, { headers: { 'X-Internal-Token': process.env.INTERNAL_API_TOKEN } });
module.exports = { authenticate, roles, owns, internal, call };
