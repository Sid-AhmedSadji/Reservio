const store = require('../../shared/store');
const { appFor, listen, fail } = require('../../shared/http');
const { authenticate, roles, owns } = require('../../shared/auth');
const { connectBus } = require('../../shared/bus');
const { message } = require('../../shared/messages');
const { loop } = require('../../shared/resilience');

async function handle(command) {
    if (!['DebiterClient', 'RembourserClient'].includes(command.type)) return;
    // An unavailable provider is retriable and does not commit the inbox entry.
    if (command.type === 'DebiterClient' && command.payload.scenario === 'indisponible' && Date.now() < (Date.parse(command.occurredAt) + Number(process.env.PAYMENT_FAILURE_MS || 30000))) throw new Error('Prestataire simulé indisponible.');
    await store.consume(command, async tx => {
        const id = command.aggregateId;
        await store.lock(tx, 'paiement', id);
        let payment = await store.get(tx, 'paiement', id, true);
        let type;
        if (command.type === 'RembourserClient') {
            payment ||= { _id: id, ...command.payload, statut: 'neutralise', reference: `sim_${id}`, createdAt: new Date().toISOString() };
            if (payment.statut === 'accepte') { payment.statut = 'rembourse'; payment.refundedAt = new Date().toISOString(); }
            // Tombstone also prevents a late or replayed debit from taking effect.
            payment.refundRequested = true; type = 'PaiementRembourse';
        } else {
            if (!payment) payment = { _id: id, ...command.payload, statut: command.payload.scenario === 'refuse' ? 'refuse' : 'accepte', reference: `sim_${id}`, createdAt: new Date().toISOString(), prestataire: 'simulateur' };
            type = payment.statut === 'accepte' && !payment.refundRequested ? 'PaiementAccepte' : 'PaiementRefuse';
        }
        await store.put(tx, 'paiement', payment);
        await store.emit(tx, message(type, id, { paiement: payment }, { id: `${command.id}:result`, causationId: command.id }));
    });
}
async function main() {
    await store.initialize();
    const app = appFor('payments', store.ping);
    app.use('/API/V2/paiement', authenticate);
    app.get('/API/V2/paiement', async (req, res) => res.json((await store.all('paiement')).filter(p => !p.hidden && owns(req.utilisateur, p))));
    app.get('/API/V2/paiement/:id', async (req, res) => {
        const p = await store.get(null, 'paiement', req.params.id);
        if (!p || p.hidden || !owns(req.utilisateur, p)) fail(404, 'Paiement introuvable.'); res.json(p);
    });
    app.patch('/API/V2/paiement/:id', roles('admin', 'partenaire'), async (req, res) => {
        const p = await store.transaction(async tx => {
            const value = await store.get(tx, 'paiement', req.params.id, true);
            if (!value || !owns(req.utilisateur, value)) fail(404, 'Paiement introuvable.');
            for (const field of ['titre', 'description']) if (typeof req.body[field] === 'string') value[field] = req.body[field].slice(0, 1000);
            await store.put(tx, 'paiement', value); return value;
        }); res.json(p);
    });
    app.delete('/API/V2/paiement/:id', roles('admin', 'partenaire'), async (req, res) => {
        await store.transaction(async tx => {
            const p = await store.get(tx, 'paiement', req.params.id, true);
            if (!p || !owns(req.utilisateur, p)) fail(404, 'Paiement introuvable.');
            p.hidden = true; await store.put(tx, 'paiement', p);
        }); res.status(204).end();
    });
    const bus = await connectBus('payments', ['reservio.payments.commands'], handle);
    const stop = loop(() => store.publish(bus.send));
    await listen(app, async () => { await stop(); await bus.close(); await store.close(); });
}
module.exports = { main, handle };
