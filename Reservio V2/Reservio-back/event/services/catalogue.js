const { appFor, listen, fail } = require('../shared/http');
const { authenticate, roles, call } = require('../shared/auth');
const { connectBus } = require('../shared/bus');
const { jsonFetch } = require('../shared/resilience');
const { randomBytes } = require('node:crypto');
const base = process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200';
const convert = (value, from, to) => Array.isArray(value) ? value.map(v => convert(v, from, to)) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k === from ? to : k, convert(v, from, to)])) : value;
const es = async (route, method = 'GET', body) => convert(await jsonFetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(convert(body, '_id', 'reservioId')), idempotent: method !== 'POST' }), 'reservioId', '_id');
async function main() {
    for (const index of ['reservio-offers', 'reservio-searches']) {
        try { await es(`/${index}`, 'PUT', { settings: { number_of_shards: 1, number_of_replicas: 0 } }); }
        catch (error) { if (error.status !== 400) throw error; }
    }
    const app = appFor('catalogue', () => es('/_cluster/health'));
    const cache = new Map();
    app.get('/API/V1/catalogue', async (req, res) => {
        const q = req.query.q || '', zone = req.query.zone || '';
        if (typeof q !== 'string' || typeof zone !== 'string' || q.length > 200 || zone.length > 200) fail(400, 'Recherche invalide.');
        const key = JSON.stringify([q, zone]);
        try {
            const must = [];
            if (q) must.push({ simple_query_string: { query: q, fields: ['titre^3', 'description', 'zone', 'adresse', 'partenaire'], default_operator: 'and' } });
            if (zone) must.push({ match: { zone } });
            const result = await es('/reservio-offers/_search', 'POST', { size: 500, query: { bool: { must, must_not: [{ term: { archive: true } }] } } });
            const rows = result.hits.hits.map(hit => hit._source);
            if (cache.size >= 100) cache.delete(cache.keys().next().value);
            cache.set(key, { rows, at: Date.now() }); res.json(rows);
        } catch (error) {
            const previous = cache.get(key);
            if (!previous || Date.now() - previous.at > 60000) throw error;
            res.set('X-Degraded', 'catalogue-stale').json(previous.rows);
        }
    });
    app.get('/API/V1/catalogue/:id', async (req, res) => {
        const offer = (await es(`/reservio-offers/_doc/${encodeURIComponent(req.params.id)}`))._source;
        if (offer.archive) fail(404, 'Offre indisponible.'); res.json(offer);
    });
    app.get('/API/V1/catalogue/:id/planning', async (req, res) => {
        const offer = (await es(`/reservio-offers/_doc/${encodeURIComponent(req.params.id)}`))._source;
        let occupied = [], degraded = false;
        try { occupied = await call('reservations', `/occupied/${req.params.id}`); }
        catch { degraded = true; res.set('X-Degraded', 'availability-unavailable'); }
        const busy = new Set(occupied.map(s => s.creneauId));
        res.json({ catalogueId: offer._id, degraded, creneaux: (offer.creneaux || []).map(s => ({ ...s,
            disponible: !degraded && !offer.archive && Date.parse(s.debut) > Date.now() && !busy.has(s._id),
            etat: degraded ? 'inconnu' : Date.parse(s.debut) <= Date.now() ? 'passe' : busy.has(s._id) ? 'reserve' : 'disponible',
        })) });
    });
    app.use('/API/V1/recherche', authenticate, roles('admin', 'partenaire'));
    app.get('/API/V1/recherche', async (req, res) => {
        const result = await es('/reservio-searches/_search', 'POST', { size: 500, query: req.utilisateur.role === 'admin' ? { match_all: {} } : { term: { 'ownerId.keyword': req.utilisateur._id } } });
        res.json(result.hits.hits.map(hit => hit._source));
    });
    app.post('/API/V1/recherche', async (req, res) => {
        const doc = { _id: randomBytes(12).toString('hex'), ownerId: req.utilisateur._id };
        for (const field of ['titre', 'description', 'zone', 'date']) if (typeof req.body[field] === 'string') doc[field] = req.body[field].slice(0, 1000);
        await es(`/reservio-searches/_doc/${doc._id}?refresh=wait_for`, 'PUT', doc); res.status(201).json(doc);
    });
    for (const method of ['get', 'patch', 'delete']) app[method]('/API/V1/recherche/:id', async (req, res) => {
        const url = `/reservio-searches/_doc/${encodeURIComponent(req.params.id)}`;
        const doc = (await es(url))._source;
        if (req.utilisateur.role !== 'admin' && doc.ownerId !== req.utilisateur._id) fail(404, 'Recherche introuvable.');
        if (method === 'delete') { await es(url + '?refresh=wait_for', 'DELETE'); return res.status(204).end(); }
        if (method === 'patch') {
            for (const field of ['titre', 'description', 'zone', 'date']) if (typeof req.body[field] === 'string') doc[field] = req.body[field].slice(0, 1000);
            await es(url + '?refresh=wait_for', 'PUT', doc);
        }
        res.json(doc);
    });
    const bus = await connectBus('catalogue', ['reservio.offers.events'], async event => {
        if (event.type !== 'OffrePubliee') return;
        const offer = event.payload.offer;
        try {
            await es(`/reservio-offers/_doc/${encodeURIComponent(offer._id)}?version=${offer.revision}&version_type=external&refresh=wait_for`, 'PUT', offer);
        } catch (error) { if (error.status !== 409) throw error; } // duplicate/older revision
        cache.clear();
    });
    await listen(app, () => bus.close());
}
module.exports = { main };
