const { randomBytes, scrypt: scryptCallback, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(scryptCallback);
const SESSION_MS = 8 * 60 * 60 * 1000;
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
function credentials(body = {}) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof body.motDePasse !== 'string' || !body.motDePasse || body.motDePasse.length > 256) {
        throw Object.assign(new Error('Un e-mail et un mot de passe valides sont obligatoires.'), { status: 400 });
    }
    return { email, motDePasse: body.motDePasse };
}
async function hashPassword(password) {
    const salt = randomBytes(16).toString('hex');
    const hash = await scrypt(password, salt, 64, options);
    return `${salt}:${hash.toString('hex')}`;
}
async function verifyPassword(password, stored) {
    const [salt, hash] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
    const computed = await scrypt(password, salt, 64, options);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === computed.length && timingSafeEqual(expected, computed) && !!stored;
}
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const publicPartner = partner => ({ _id: partner._id, nom: partner.nom, email: partner.email, role: partner.role });
async function initializePartners(db) {
    await db.collection('partenaires').createIndex({ email: 1 }, { unique: true });
    await db.collection('partenaires').createIndex({ bootstrapKey: 1 }, { unique: true, partialFilterExpression: { bootstrapKey: { $exists: true } } });
    await db.collection('sessionsPartenaires').createIndex({ tokenHash: 1 }, { unique: true });
    await db.collection('sessionsPartenaires').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
}
module.exports = { SESSION_MS, credentials, hashPassword, verifyPassword, tokenHash, publicPartner, initializePartners };
