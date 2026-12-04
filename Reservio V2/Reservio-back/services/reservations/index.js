const { randomBytes } = require('node:crypto');
const store = require('../../shared/store');
const { appFor, listen, fail } = require('../../shared/http');
const { authenticate, roles, owns, call } = require('../../shared/auth');
const { connectBus } = require('../../shared/bus');
const { message } = require('../../shared/messages');
const { loop } = require('../../shared/resilience');
const { startSagaWorker } = require('./saga/worker');
const id = () => randomBytes(12).toString('hex');

async function main() {
    await store.initialize();
    const app = appFor('reservations', store.ping);
    app.get('/internal/occupied/:id', async (req, res) => {
        res.json(await store.occupied(req.params.id));
    });
    app.use('/API/V2', authenticate);
    app.post('/API/V2/reservation', roles('partenaire', 'usager'), async (req, res) => {
        const body = req.body || {};
        if (body.nom !== undefined && (typeof body.nom !== 'string' || body.nom.length > 200)) fail(400, 'Nom invalide.');
        if (body.emailClient !== undefined && (typeof body.emailClient !== 'string' || body.emailClient.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(body.emailClient))) fail(400, 'Adresse e-mail invalide.');
        if (!/^[a-f0-9]{24}$/.test(body.catalogueId || '') || !/^[a-f0-9]{24}$/.test(body.creneauId || '')) fail(400, 'Offre et créneau valides obligatoires.');
        const offer = await call('partners', `/offers/${body.catalogueId}`);
        if (!offer || offer.archive) fail(400, 'Offre indisponible.');
        if (req.utilisateur.role === 'partenaire' && offer.partenaireId !== req.utilisateur._id) fail(403, 'Vous ne gérez pas cette offre.');
        const slot = offer.creneaux.find(s => s._id === body.creneauId);
        if (!slot || Date.parse(slot.debut) <= Date.now()) fail(400, 'Créneau indisponible.');
        if (body.nombrePersonnes !== undefined && body.nombrePersonnes !== 1) fail(400, 'Un créneau accueille une personne.');
        const client = req.utilisateur.role === 'usager' ? req.utilisateur : body.usagerId ? await call('identity', `/accounts/${encodeURIComponent(body.usagerId)}`) : null;
        if (client && (client.role !== 'usager' || !client.actif)) fail(400, 'Compte usager actif attendu.');
        const now = new Date(); const reservationId = id();
        const booking = { _id: reservationId, catalogueId: offer._id, creneauId: slot._id, partenaireId: offer.partenaireId,
            usagerId: client?._id, nom: body.nom || client?.nom, emailClient: client?.email || body.emailClient,
            emailPartenaire: offer.emailPartenaire, titreOffre: offer.titre, partenaire: offer.partenaire,
            numeroTelephone: typeof body.numeroTelephone === 'string' ? body.numeroTelephone.slice(0, 40) : '',
            description: typeof body.description === 'string' ? body.description.slice(0, 1000) : '',
            dateDebut: slot.debut, dateFin: slot.fin, nombrePersonnes: 1, montant: Math.round(offer.prix * 100),
            status: 'en_attente', sagaState: 'WAIT_PAYMENT', createdAt: now.toISOString(), expiresAt: new Date(+now + 900000).toISOString(), bookingKey: `${offer._id}:${slot._id}` };
        if (typeof booking.nom !== 'string' || !booking.nom.trim() || !Number.isSafeInteger(booking.montant) || booking.montant <= 0) fail(400, 'Nom et montant valides obligatoires.');
        await store.transaction(async tx => {
            await store.occupy(tx, booking);
            await store.put(tx, 'reservation', booking);
            await store.put(tx, 'saga', { _id: reservationId, state: 'WAIT_PAYMENT', deadlineAt: booking.expiresAt, history: [{ state: 'WAIT_PAYMENT', at: now.toISOString() }] });
            await store.emit(tx, message('ReservationDemandee', reservationId, { reservationId, catalogueId: offer._id }));
        });
        res.status(201).json(booking);
    });
    app.get('/API/V2/reservation', async (req, res) => res.json((await store.all('reservation')).filter(b => !b.hidden && owns(req.utilisateur, b))));
    app.get('/API/V2/reservation/:id', async (req, res) => {
        const booking = await store.get(null, 'reservation', req.params.id);
        if (!booking || booking.hidden || !owns(req.utilisateur, booking)) fail(404, 'Réservation introuvable.'); res.json(booking);
    });
    app.get('/API/V2/reservation/:id/saga', async (req, res) => {
        const booking = await store.get(null, 'reservation', req.params.id);
        if (!booking || !owns(req.utilisateur, booking)) fail(404, 'Réservation introuvable.');
        const saga = await store.get(null, 'saga', req.params.id); res.json({ ...saga, reservation: booking });
    });
    app.post('/API/V2/paiement', async (req, res) => {
        if (typeof req.body?.reservationId !== 'string' || !/^[a-f0-9]{24}$/.test(req.body.reservationId)) fail(400, 'Identifiant de réservation invalide.');
        const saga = await store.transaction(async tx => {
            const saga = await store.get(tx, 'saga', req.body.reservationId, true);
            const b = await store.get(tx, 'reservation', req.body.reservationId, true);
            if (!b || !owns(req.utilisateur, b)) fail(404, 'Réservation introuvable.');
            if (req.body.montant !== b.montant || !['accepte', 'refuse', 'indisponible'].includes(req.body.scenario || 'accepte')) fail(400, 'Montant ou scénario invalide.');
            if (['CANCELLED', 'EXPIRED'].includes(saga.state)) fail(409, 'Réservation annulée ou expirée.');
            if (saga.state === 'WAIT_PAYMENT' && Date.now() >= Date.parse(saga.deadlineAt)) fail(410, 'Réservation expirée.');
            if (saga.paymentRequested && saga.paymentScenario !== (req.body.scenario || 'accepte')) fail(409, 'Une demande de paiement existe déjà.');
            saga.paymentRequested = true; saga.paymentScenario = req.body.scenario || 'accepte';
            await store.put(tx, 'saga', saga); return saga;
        });
        res.status(202).json({ _id: saga._id, sagaId: saga._id, reservationId: saga._id, statut: 'en_attente', montant: req.body.montant });
    });
    app.patch('/API/V2/reservation/:id', roles('partenaire', 'admin'), async (req, res) => {
        const booking = await store.transaction(async tx => {
            const saga = await store.get(tx, 'saga', req.params.id, true);
            const b = await store.get(tx, 'reservation', req.params.id, true);
            if (!b || !owns(req.utilisateur, b)) fail(404, 'Réservation introuvable.');
            if (req.body.status && req.body.status !== b.status && req.body.status !== 'annulee') fail(400, 'La confirmation est pilotée par la saga.');
            if (req.body.status === 'annulee') { saga.cancelRequested = true; await store.put(tx, 'saga', saga); }
            for (const field of ['nom', 'description', 'numeroTelephone']) if (typeof req.body[field] === 'string') b[field] = req.body[field].slice(0, 1000);
            await store.put(tx, 'reservation', b); return b;
        }); res.json(booking);
    });
    app.delete('/API/V2/reservation/:id', roles('admin', 'partenaire'), async (req, res) => {
        await store.transaction(async tx => {
            const b = await store.get(tx, 'reservation', req.params.id, true);
            if (!b || !owns(req.utilisateur, b)) fail(404, 'Réservation introuvable.');
            if (!['CANCELLED', 'EXPIRED'].includes(b.sagaState)) fail(409, 'Annulez la réservation et attendez la fin des compensations avant de la masquer.');
            b.hidden = true; await store.put(tx, 'reservation', b);
        }); res.status(204).end();
    });
    const bus = await connectBus('reservations', ['reservio.payments.events', 'reservio.partners.events'], event => store.consume(event, async tx => {
        if (event.causationId) await store.put(tx, 'reply', { ...event, _id: event.causationId });
    }));
    const stopRelay = loop(() => store.publish(bus.send));
    const stopSaga = startSagaWorker();
    await listen(app, async () => { await stopSaga(); await stopRelay(); await bus.close(); await store.close(); });
}
module.exports = { main };
