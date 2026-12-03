const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { MongoClient, ObjectId } = require('mongodb');
const { initializeEmails, processEmails, smtpTransport, validEmail } = require('../Modules/Notification/confirmationEmails');
const { protectPaidReservation } = require('../Modules/Reservation/reservationExpiration');
const { confirmationTemplate } = require('../Modules/Notification/confirmationTemplate');

test('modèles HTML : données échappées, dates invalides et variantes destinataires', () => {
    const data = { reservation: { _id: '<script>danger</script>', nom: '<img src=x onerror=alert(1)>', dateDebut: 'incorrect' }, catalogue: { titre: 'Art & <style>danger</style>' } };
    const client = confirmationTemplate({ ...data, recipient: 'client' });
    const partner = confirmationTemplate({ ...data, recipient: 'partenaire' });
    assert.ok(!client.includes('<script>') && !client.includes('<img') && !client.includes('<style>'));
    assert.match(client, /&lt;img/);
    assert.match(client, /Art &amp; &lt;style&gt;/);
    assert.match(client, /Non renseigné/);
    assert.match(client, /Votre prochain rendez-vous est réservé/);
    assert.match(partner, /Une nouvelle réservation payée/);
});

test('confirmations durables : deux destinataires, concurrence, reprise SMTP et absence de doublons', { timeout: 180000 }, async () => {
    const mongo = await MongoMemoryServer.create();
    const client = new MongoClient(mongo.getUri());
    try {
        await client.connect(); const db = client.db('emails'); await initializeEmails(db);
        const clientId = new ObjectId(); const partnerId = new ObjectId(); const catalogueId = new ObjectId();
        await db.collection('partenaires').insertMany([
            { _id: clientId, email: 'client@example.com', nom: 'Client' },
            { _id: partnerId, email: 'partner@example.com', nom: 'Partenaire' },
        ]);
        await db.collection('catalogues').insertOne({ _id: catalogueId, titre: 'Atelier' });
        const reservations = db.collection('reservations');
        const reservation = { _id: new ObjectId(), usagerId: clientId, partenaireId: partnerId, catalogueId,
            status: 'en_attente', nom: 'Client', montant: 2500, expiresAt: new Date(Date.now() + 900000),
            dateDebut: new Date('2030-01-01T10:00:00Z'), dateFin: new Date('2030-01-01T11:00:00Z') };
        await reservations.insertOne(reservation);
        const sent = [];
        const transport = { async sendMail(mail) { sent.push(mail); return { accepted: [mail.to.address] }; } };
        await processEmails(db, transport, 'reservio@example.com');
        assert.equal(sent.length, 0, 'Aucun message avant paiement accepté.');
        const outcomes = await Promise.all([1, 2].map(() => protectPaidReservation(reservations, reservation._id, { statut: 'accepte', montant: 2500 })));
        assert.equal(outcomes.filter(Boolean).length, 1);
        assert.equal((await reservations.findOne({ _id: reservation._id })).confirmationEmailPending, true);
        // Sans SMTP : conserver deux tâches en attente, sans prétendre les avoir envoyées.
        await Promise.all([processEmails(db, null), processEmails(db, null)]);
        assert.equal(await db.collection('notifications').countDocuments({ statut: 'en_attente' }), 2);
        await Promise.all([processEmails(db, transport, 'reservio@example.com'), processEmails(db, transport, 'reservio@example.com')]);
        assert.equal(sent.length, 2);
        assert.deepEqual(sent.map(mail => mail.to.address).sort(), ['client@example.com', 'partner@example.com']);
        for (const mail of sent) {
            assert.match(mail.text, /25\.00 EUR/); assert.match(mail.text, /2030-01-01 10:00:00 UTC/);
            assert.match(mail.text, /Aucun débit bancaire réel/);
            assert.equal(mail.cc, undefined);
            assert.match(mail.html, /RÉCAPITULATIF/);
            assert.match(mail.html, /Europe\/Paris/);
            assert.match(mail.html, /Aucun débit bancaire réel/);
        }
        await processEmails(db, transport, 'reservio@example.com');
        assert.equal(sent.length, 2, 'Reprise sans nouvel envoi des confirmations déjà traitées.');
        assert.equal(await db.collection('notifications').countDocuments({ statut: 'envoye' }), 2);

        const guest = { ...reservation, _id: new ObjectId(), usagerId: undefined, emailClient: 'guest@example.com' };
        delete guest.usagerId; await reservations.insertOne(guest);
        await protectPaidReservation(reservations, guest._id, { statut: 'accepte' });
        await processEmails(db, { async sendMail() { throw new Error('SMTP password must never appear in logs'); } }, 'reservio@example.com');
        const failed = await db.collection('notifications').find({ reservationId: guest._id }).toArray();
        assert.equal(failed.length, 2);
        assert.ok(failed.every(job => job.statut === 'en_attente' && job.attempts === 1));
        assert.ok(failed.every(job => !job.lastError.includes('password')));
        await db.collection('notifications').updateMany({ reservationId: guest._id }, { $set: { nextAttemptAt: new Date(0) } });
        await processEmails(db, transport, 'reservio@example.com');
        assert.equal(sent.length, 4);
        assert.ok(sent.some(mail => mail.to.address === 'guest@example.com'));

        // Ancien client sans adresse : erreur explicite, pas de destinataire inventé.
        const legacy = { ...guest, _id: new ObjectId() }; delete legacy.emailClient;
        await reservations.insertOne(legacy); await protectPaidReservation(reservations, legacy._id, { statut: 'accepte' });
        await processEmails(db, null);
        assert.equal(await db.collection('notifications').countDocuments({ reservationId: legacy._id, statut: 'adresse_manquante' }), 1);
        assert.equal(smtpTransport({}), null);
        assert.equal(validEmail('bad\r\nBcc: other@example.com'), false);
    } finally { await client.close(); await mongo.stop(); }
});
