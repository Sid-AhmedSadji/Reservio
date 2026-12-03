const sql = require('../shared/sql');
const { appFor, listen, fail } = require('../shared/http');
const { authenticate, roles, owns } = require('../shared/auth');
const { connectBus } = require('../shared/bus');
const { message } = require('../shared/messages');
const { loop } = require('../shared/resilience');

async function handle(command) {
    if (!['DebiterClient', 'RembourserClient'].includes(command.type)) return;
    // An unavailable provider is retriable and does not commit the inbox entry.
    if (command.type === 'DebiterClient' && command.payload.scenario === 'indisponible' && Date.now() < (Date.parse(command.occurredAt) + Number(process.env.PAYMENT_FAILURE_MS || 30000))) throw new Error('Prestataire simulé indisponible.');
    await sql.consume(command, async tx => {
        const id = command.aggregateId;
        await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id]);
        let payment = await sql.get(tx, 'paiement', id, true);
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
        await sql.put(tx, 'paiement', payment);
        await sql.emit(tx, message(type, id, { paiement: payment }, { id: `${command.id}:result`, causationId: command.id }));
    });
}
async function main() {
    await sql.initialize();
    const app = appFor('payments', () => sql.pool.query('SELECT 1'));
    app.use('/API/V1/paiement', authenticate);
    app.get('/API/V1/paiement', async (req, res) => res.json((await sql.all('paiement')).filter(p => !p.hidden && owns(req.utilisateur, p))));
    app.get('/API/V1/paiement/:id', async (req, res) => {
        const p = await sql.get(sql.pool, 'paiement', req.params.id);
        if (!p || p.hidden || !owns(req.utilisateur, p)) fail(404, 'Paiement introuvable.'); res.json(p);
    });
    app.patch('/API/V1/paiement/:id', roles('admin', 'partenaire'), async (req, res) => {
        const p = await sql.transaction(async tx => {
            const value = await sql.get(tx, 'paiement', req.params.id, true);
            if (!value || !owns(req.utilisateur, value)) fail(404, 'Paiement introuvable.');
            for (const field of ['titre', 'description']) if (typeof req.body[field] === 'string') value[field] = req.body[field].slice(0, 1000);
            await sql.put(tx, 'paiement', value); return value;
        }); res.json(p);
    });
    app.delete('/API/V1/paiement/:id', roles('admin', 'partenaire'), async (req, res) => {
        await sql.transaction(async tx => {
            const p = await sql.get(tx, 'paiement', req.params.id, true);
            if (!p || !owns(req.utilisateur, p)) fail(404, 'Paiement introuvable.');
            p.hidden = true; await sql.put(tx, 'paiement', p);
        }); res.status(204).end();
    });
    const bus = await connectBus('payments', ['reservio.payments.commands'], handle);
    const stop = loop(() => sql.publish(bus.send));
    await listen(app, async () => { await stop(); await bus.close(); await sql.pool.end(); });
}
module.exports = { main, handle };
