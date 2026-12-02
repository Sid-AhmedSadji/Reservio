const nodemailer = require('nodemailer');
const { randomUUID } = require('node:crypto');
const { confirmationTemplate } = require('./confirmationTemplate');

const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);

function smtpTransport(env = process.env) {
    if (!env.SMTP_HOST || !env.SMTP_FROM) return null;
    const port = Number(env.SMTP_PORT || 587);
    return nodemailer.createTransport({
        host: env.SMTP_HOST, port, secure: port === 465,
        requireTLS: true,
        ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
    });
}

async function initializeEmails(db) {
    await db.collection('notifications').createIndex({ autoKey: 1 }, {
        name: 'unique_confirmation_email', unique: true,
        partialFilterExpression: { autoKey: { $type: 'string' } },
    });
    await db.collection('notifications').createIndex({ automatique: 1, statut: 1, nextAttemptAt: 1 });
}

// Le marqueur est écrit dans la même opération atomique que l'acceptation du paiement.
// Les upserts permettent de reprendre après un arrêt entre les deux destinataires.
async function queueConfirmation(db, reservation) {
    if (!reservation.confirmationEmailPending || !reservation.paidAt) return;
    const accounts = db.collection('partenaires');
    const client = reservation.usagerId ? await accounts.findOne({ _id: reservation.usagerId }) : null;
    const partner = reservation.partenaireId ? await accounts.findOne({ _id: reservation.partenaireId }) : null;
    const catalogue = reservation.catalogueId ? await db.collection('catalogues').findOne({ _id: reservation.catalogueId }) : null;
    const date = value => value ? new Date(value).toISOString().replace('T', ' ').replace('.000Z', ' UTC') : 'Non renseigné';
    const amount = reservation.montant ?? reservation.paiementAccepte?.montant;
    const details = [
        `Réservation : ${reservation._id}`,
        `Offre : ${catalogue?.titre || 'Réservation'}`,
        `Client : ${reservation.nom || client?.nom || 'Client'}`,
        `Début : ${date(reservation.dateDebut)}`,
        `Fin : ${date(reservation.dateFin)}`,
        `Montant : ${Number.isFinite(amount) ? (amount / 100).toFixed(2) + ' EUR' : 'Non renseigné'}`,
        'Paiement accepté dans le simulateur Réservio. Aucun débit bancaire réel.',
    ].join('\n');
    for (const [recipient, email] of [['client', client?.email || reservation.emailClient], ['partenaire', partner?.email]]) {
        const autoKey = `paiement:${reservation._id}:${recipient}`;
        const now = new Date();
        const job = {
            autoKey, automatique: true, evenement: 'paiement_accepte', destinataireRole: recipient,
            reservationId: reservation._id, partenaireId: reservation.partenaireId,
            ...(recipient === 'client' && reservation.usagerId ? { usagerId: reservation.usagerId } : {}),
            destinataire: validEmail(email) ? email.trim() : '',
            sujet: recipient === 'client' ? 'Confirmation de votre réservation — paiement accepté' : 'Réservation payée sur votre catalogue',
            message: `${recipient === 'client' ? 'Votre paiement a été accepté. Votre créneau est réservé.' : 'Un client a payé sa réservation sur votre catalogue.'}\n\n${details}`,
            html: confirmationTemplate({ recipient, reservation, catalogue, client, partner }),
            statut: validEmail(email) ? 'en_attente' : 'adresse_manquante',
            createdAt: now, nextAttemptAt: now, attempts: 0,
        };
        try { await db.collection('notifications').updateOne({ autoKey }, { $setOnInsert: job }, { upsert: true }); }
        catch (error) { if (error.code !== 11000) throw error; }
    }
    await db.collection('reservations').updateOne({ _id: reservation._id }, { $unset: { confirmationEmailPending: '' } });
}

async function processEmails(db, transport, from) {
    const pending = await db.collection('reservations').find({ confirmationEmailPending: true }).limit(100).toArray();
    for (const reservation of pending) await queueConfirmation(db, reservation);
    if (!transport) return; // Aucune fausse confirmation d'envoi sans SMTP.
    const notifications = db.collection('notifications');
    for (let i = 0; i < 20; i++) {
        const now = new Date(); const lease = randomUUID();
        const job = await notifications.findOneAndUpdate({
            automatique: true, nextAttemptAt: { $lte: now },
            $or: [{ statut: 'en_attente' }, { statut: 'en_cours', leaseUntil: { $lte: now } }],
        }, { $set: { statut: 'en_cours', lease, leaseUntil: new Date(now.getTime() + 300000) }, $inc: { attempts: 1 } }, { returnDocument: 'after' });
        if (!job) break;
        try {
            const info = await transport.sendMail({ from, to: { address: job.destinataire }, subject: job.sujet, text: job.message, ...(job.html ? { html: job.html } : {}),
                messageId: `<reservio-${job._id}@${from.match(/@([^>\s]+)/)?.[1] || 'reservio.local'}>` });
            if (!info.accepted?.length) throw new Error('SMTP_REFUSED');
            await notifications.updateOne({ _id: job._id, lease }, { $set: { statut: 'envoye', sentAt: new Date() }, $unset: { lease: '', leaseUntil: '', lastError: '' } });
        } catch {
            await notifications.updateOne({ _id: job._id, lease }, { $set: {
                statut: 'en_attente', lastError: 'Envoi SMTP indisponible ou refusé. Nouvelle tentative automatique.',
                nextAttemptAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(job.attempts, 7))),
            }, $unset: { lease: '', leaseUntil: '' } });
        }
    }
}

function startEmailWorker(db) {
    const transport = smtpTransport();
    let active;
    const tick = () => {
        if (active) return;
        active = processEmails(db, transport, process.env.SMTP_FROM)
            .catch(() => console.error('Traitement des confirmations e-mail interrompu ; reprise automatique.'))
            .finally(() => { active = null; });
    };
    tick(); const timer = setInterval(tick, 10000); timer.unref();
    return async () => { clearInterval(timer); await active; transport?.close(); };
}

module.exports = { validEmail, smtpTransport, initializeEmails, queueConfirmation, processEmails, startEmailWorker };
