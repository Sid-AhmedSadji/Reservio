const mongo = require('../../shared/mongo');
const { appFor, listen } = require('../../shared/http');
const { authenticate, roles, owns } = require('../../shared/auth');
const { connectBus } = require('../../shared/bus');
const { loop } = require('../../shared/resilience');
const nodemailer = require('nodemailer');
async function main() {
    const db = await mongo.connect(), jobs = db.collection('notifications');
    const app = appFor('notifications', () => db.command({ ping: 1 }));
    app.get('/API/V2/notification', authenticate, roles('admin', 'partenaire'), async (req, res) => {
        const rows = await jobs.find(req.utilisateur.role === 'admin' ? {} : { partenaireId: req.utilisateur._id }).limit(500).toArray();
        res.json(rows);
    });
    app.get('/API/V2/notification/:id', authenticate, roles('admin', 'partenaire'), async (req, res) => {
        const row = await jobs.findOne({ _id: req.params.id });
        if (!row || !owns(req.utilisateur, row)) return res.status(404).json({ message: 'Notification introuvable.' }); res.json(row);
    });
    const bus = await connectBus('notifications', ['reservio.reservations.events'], async event => {
        if (!['ReservationConfirmee', 'ReservationAnnulee'].includes(event.type)) return;
        const b = event.payload.reservation;
        for (const [recipient, email] of [['client', b.emailClient], ['partenaire', b.emailPartenaire]]) {
            const job = { _id: `${event.id}:${recipient}`, evenement: event.type, reservationId: b._id, partenaireId: b.partenaireId,
                ...(recipient === 'client' ? { usagerId: b.usagerId } : {}), destinataire: email || '',
                sujet: event.type === 'ReservationConfirmee' ? 'Réservation confirmée' : 'Réservation annulée',
                message: `${b.nom} — ${b.titreOffre}\n${b.dateDebut}\n${event.type === 'ReservationConfirmee' ? 'Paiement simulé accepté et séjour confirmé.' : event.payload.reason || 'Annulation terminée.'}\nAucun débit bancaire réel.`,
                statut: email ? 'en_attente' : 'adresse_manquante', attempts: 0, nextAttemptAt: new Date(), createdAt: new Date() };
            await jobs.updateOne({ _id: job._id }, { $setOnInsert: job }, { upsert: true });
        }
    });
    const transport = process.env.SMTP_HOST && process.env.SMTP_FROM ? nodemailer.createTransport({
        host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_PORT === '465', requireTLS: true,
        ...(process.env.SMTP_USER ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } } : {}),
        connectionTimeout: 5000, socketTimeout: 10000,
    }) : null;
    const stop = loop(async () => {
        if (!transport) return;
        const lease = require('node:crypto').randomUUID(), now = new Date();
        const job = await jobs.findOneAndUpdate({ nextAttemptAt: { $lte: now }, $or: [{ statut: 'en_attente' }, { statut: 'en_cours', leaseUntil: { $lte: now } }] },
            { $set: { statut: 'en_cours', lease, leaseUntil: new Date(Date.now() + 60000) }, $inc: { attempts: 1 } }, { returnDocument: 'after' });
        if (!job) return;
        try {
            const result = await transport.sendMail({ from: process.env.SMTP_FROM, to: { address: job.destinataire }, subject: job.sujet, text: job.message,
                messageId: `<${job._id.replaceAll(':', '-')}@reservio.local>` });
            if (!result.accepted?.length) throw new Error('Destinataire refusé.');
            await jobs.updateOne({ _id: job._id, lease }, { $set: { statut: 'envoye', sentAt: new Date() }, $unset: { lease: '', leaseUntil: '' } });
        } catch {
            await jobs.updateOne({ _id: job._id, lease }, { $set: { statut: 'en_attente', nextAttemptAt: new Date(Date.now() + Math.min(3600000, 1000 * 2 ** Math.min(job.attempts, 12))) }, $unset: { lease: '', leaseUntil: '' } });
        }
    });
    await listen(app, async () => { await stop(); transport?.close(); await bus.close(); await mongo.client.close(); });
}
module.exports = { main };
