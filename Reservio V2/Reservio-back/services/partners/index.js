const { randomBytes } = require('node:crypto');
const mongo = require('../../shared/mongo');
const { appFor, listen, fail } = require('../../shared/http');
const { authenticate, roles, call } = require('../../shared/auth');
const { connectBus } = require('../../shared/bus');
const { message } = require('../../shared/messages');
const { loop } = require('../../shared/resilience');
const id = () => randomBytes(12).toString('hex');
const publicOffer = ({ pendingEvents, ...offer }) => offer;

async function main() {
    const db = await mongo.connect(), offers = db.collection('offers'), confirmations = db.collection('confirmations');
    const app = appFor('partners', () => db.command({ ping: 1 }));
    app.get('/internal/offers/:id', async (req, res) => {
        const offer = await offers.findOne({ _id: req.params.id }); res.json(offer ? publicOffer(offer) : null);
    });
    app.use('/API/V2', authenticate, roles('admin', 'partenaire'));
    function fields(body) {
        const result = {};
        for (const key of ['titre', 'description', 'zone', 'adresse', 'imageVille']) {
            if (body[key] !== undefined) { if (typeof body[key] !== 'string' || body[key].length > 2000) fail(400, 'Champ texte invalide.'); result[key] = body[key]; }
        }
        if (body.prix !== undefined) { if (!Number.isFinite(body.prix) || body.prix <= 0) fail(400, 'Prix positif obligatoire.'); result.prix = body.prix; }
        if (body.confirmationSimulation !== undefined) {
            if (!['accepte', 'refuse', 'indisponible'].includes(body.confirmationSimulation)) fail(400, 'Simulation partenaire invalide.');
            result.confirmationSimulation = body.confirmationSimulation;
        }
        return result;
    }
    async function saveOffer(offer, previousRevision) {
        const event = message('OffrePubliee', offer._id, { offer }, { id: `${offer._id}:OffrePubliee:${offer.revision}` });
        if (previousRevision === undefined) await offers.insertOne({ ...offer, pendingEvents: [event] });
        else {
            const result = await offers.updateOne({ _id: offer._id, revision: previousRevision }, { $set: offer, $push: { pendingEvents: event } });
            if (!result.modifiedCount) fail(409, 'Offre modifiée simultanément. Actualisez puis réessayez.');
        }
    }
    async function owned(req) {
        const offer = await offers.findOne({ _id: req.params.id, archive: { $ne: true } });
        if (!offer || req.utilisateur.role !== 'admin' && offer.partenaireId !== req.utilisateur._id) fail(404, 'Offre introuvable.');
        return publicOffer(offer);
    }
    app.post('/API/V2/catalogue', async (req, res) => {
        const owner = req.utilisateur.role === 'admin' ? await call('identity', `/accounts/${encodeURIComponent(req.body.partenaireId || '')}`) : req.utilisateur;
        if (!owner || owner.role !== 'partenaire' || !owner.actif) fail(400, 'Partenaire actif obligatoire.');
        const offer = { _id: id(), ...fields(req.body), partenaireId: owner._id, partenaire: owner.nom, emailPartenaire: owner.email, creneaux: [], archive: false, revision: 1 };
        if (!offer.titre || !offer.prix) fail(400, 'Titre et prix obligatoires.');
        await saveOffer(offer); res.status(201).json(offer);
    });
    app.patch('/API/V2/catalogue/:id', async (req, res) => {
        const offer = await owned(req), revision = offer.revision;
        if (req.body.partenaireId && req.body.partenaireId !== offer.partenaireId || req.body.creneaux) fail(400, 'Propriétaire et créneaux protégés.');
        Object.assign(offer, fields(req.body), { revision: revision + 1 }); await saveOffer(offer, revision); res.json(offer);
    });
    app.delete('/API/V2/catalogue/:id', async (req, res) => {
        const offer = await owned(req), revision = offer.revision; offer.archive = true; offer.revision++;
        await saveOffer(offer, revision); res.status(204).end();
    });
    app.post('/API/V2/catalogue/:id/creneaux', async (req, res) => {
        const offer = await owned(req), revision = offer.revision;
        const debut = Date.parse(req.body.debut), fin = Date.parse(req.body.fin);
        if (!Number.isFinite(debut) || !Number.isFinite(fin) || debut <= Date.now() || fin <= debut) fail(400, 'Dates de créneau invalides.');
        if (offer.creneaux.some(s => Date.parse(s.debut) < fin && Date.parse(s.fin) > debut)) fail(409, 'Créneaux superposés.');
        const slot = { _id: id(), debut: new Date(debut).toISOString(), fin: new Date(fin).toISOString() };
        offer.creneaux.push(slot); offer.revision++; await saveOffer(offer, revision); res.status(201).json(slot);
    });
    const bus = await connectBus('partners', ['reservio.partners.commands'], async command => {
        if (!['ConfirmerSejour', 'AnnulerSejour'].includes(command.type)) return;
        for (let attempt = 0; attempt < 8; attempt++) {
            const current = await confirmations.findOne({ _id: command.aggregateId });
            if (current?.processed?.includes(command.id)) return;
            const offer = await offers.findOne({ _id: command.payload.catalogueId });
            if (command.type === 'ConfirmerSejour' && offer?.confirmationSimulation === 'indisponible') throw new Error('Partenaire simulé indisponible.');
            const accepted = offer && !offer.archive && offer.confirmationSimulation !== 'refuse' && current?.state !== 'cancelled';
            const type = command.type === 'AnnulerSejour' ? 'SejourAnnuleParPartenaire' : accepted ? 'SejourConfirmeParPartenaire' : 'SejourRefuseParPartenaire';
            const reply = message(type, command.aggregateId, { reservationId: command.aggregateId }, { id: `${command.id}:result`, causationId: command.id });
            const state = command.type === 'AnnulerSejour' ? 'cancelled' : accepted ? 'confirmed' : 'refused';
            if (!current) {
                try { await confirmations.insertOne({ _id: command.aggregateId, state, revision: 1, processed: [command.id], pendingEvents: [reply] }); return; }
                catch (error) { if (error.code !== 11000) throw error; }
            } else {
                const result = await confirmations.updateOne({ _id: current._id, revision: current.revision }, {
                    $set: { state }, $inc: { revision: 1 }, $push: { processed: command.id, pendingEvents: reply },
                });
                if (result.modifiedCount) return;
            }
        }
        throw new Error('Conflit de confirmation partenaire, nouvelle tentative.');
    });
    const stop = loop(async () => { await mongo.relay(offers, bus.send); await mongo.relay(confirmations, bus.send); });
    await listen(app, async () => { await stop(); await bus.close(); await mongo.client.close(); });
}
module.exports = { main };
