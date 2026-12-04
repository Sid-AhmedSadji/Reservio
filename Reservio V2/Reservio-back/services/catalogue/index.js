const { appFor, listen, fail } = require('../../shared/http');
const { authenticate, roles, call } = require('../../shared/auth');
const { connectBus } = require('../../shared/bus');
const mongo = require('../../shared/mongo');
const { randomBytes } = require('node:crypto');

const literal = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const publicOffer = offer => Object.fromEntries(['_id', 'titre', 'description', 'zone', 'adresse', 'imageVille', 'prix', 'partenaire', 'partenaireId', 'creneaux', 'revision', 'archive'].filter(key => Object.hasOwn(offer, key)).map(key => [key, offer[key]]));
function searchFilter(q, zone) {
    if (typeof q !== 'string' || typeof zone !== 'string' || q.length > 200 || zone.length > 200) fail(400, 'Recherche invalide.');
    const filter = { archive: { $ne: true } };
    if (zone) filter.zone = { $regex: literal(zone), $options: 'i' };
    const words = q.trim().split(/\s+/).filter(Boolean);
    if (words.length) filter.$and = words.map(word => ({ $or: ['titre', 'description', 'zone', 'adresse', 'partenaire'].map(field => ({ [field]: { $regex: literal(word), $options: 'i' } })) }));
    return filter;
}
async function applyOffer(offers, offer) {
    try { await offers.replaceOne({ _id: offer._id, revision: { $lt: offer.revision } }, offer, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
}
async function main() {
    const db = await mongo.connect();
    const offers = db.collection('offers'), searches = db.collection('searches');
    await searches.createIndex({ ownerId: 1 });
    const app = appFor('catalogue', () => db.command({ ping: 1 }));
    const getOffer = async id => {
        const offer = await offers.findOne({ _id: id, archive: { $ne: true } });
        if (!offer) fail(404, 'Offre indisponible.');
        return offer;
    };
    app.get('/API/V2/catalogue', async (req, res) => res.json((await offers.find(searchFilter(req.query.q || '', req.query.zone || '')).maxTimeMS(3000).limit(500).toArray()).map(publicOffer)));
    app.get('/API/V2/catalogue/:id', async (req, res) => res.json(publicOffer(await getOffer(req.params.id))));
    app.get('/API/V2/catalogue/:id/planning', async (req, res) => {
        const offer = await getOffer(req.params.id);
        let occupied = [], degraded = false;
        try { occupied = await call('reservations', `/occupied/${req.params.id}`); }
        catch { degraded = true; res.set('X-Degraded', 'availability-unavailable'); }
        const busy = new Set(occupied.map(s => s.creneauId));
        res.json({ catalogueId: offer._id, degraded, creneaux: (offer.creneaux || []).map(s => ({ ...s,
            disponible: !degraded && Date.parse(s.debut) > Date.now() && !busy.has(s._id),
            etat: degraded ? 'inconnu' : Date.parse(s.debut) <= Date.now() ? 'passe' : busy.has(s._id) ? 'reserve' : 'disponible',
        })) });
    });
    app.use('/API/V2/recherche', authenticate, roles('admin', 'partenaire'));
    app.get('/API/V2/recherche', async (req, res) => res.json(await searches.find(req.utilisateur.role === 'admin' ? {} : { ownerId: req.utilisateur._id }).limit(500).toArray()));
    app.post('/API/V2/recherche', async (req, res) => {
        const doc = { _id: randomBytes(12).toString('hex'), ownerId: req.utilisateur._id };
        for (const field of ['titre', 'description', 'zone', 'date']) if (typeof req.body[field] === 'string') doc[field] = req.body[field].slice(0, 1000);
        await searches.insertOne(doc); res.status(201).json(doc);
    });
    for (const method of ['get', 'patch', 'delete']) app[method]('/API/V2/recherche/:id', async (req, res) => {
        const filter = { _id: req.params.id, ...(req.utilisateur.role === 'admin' ? {} : { ownerId: req.utilisateur._id }) };
        const doc = await searches.findOne(filter);
        if (!doc) fail(404, 'Recherche introuvable.');
        if (method === 'delete') { await searches.deleteOne(filter); return res.status(204).end(); }
        if (method === 'patch') {
            for (const field of ['titre', 'description', 'zone', 'date']) if (typeof req.body[field] === 'string') doc[field] = req.body[field].slice(0, 1000);
            await searches.replaceOne(filter, doc);
        }
        res.json(doc);
    });
    const bus = await connectBus('catalogue', ['reservio.offers.events'], event => event.type === 'OffrePubliee' ? applyOffer(offers, event.payload.offer) : undefined);
    await listen(app, async () => { await bus.close(); await mongo.client.close(); });
}
module.exports = { main, searchFilter, applyOffer, publicOffer };
