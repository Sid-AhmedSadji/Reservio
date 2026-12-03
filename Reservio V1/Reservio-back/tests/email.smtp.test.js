const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { smtpTransport, validEmail } = require('../Modules/Notification/confirmationEmails');
const { confirmationTemplate } = require('../Modules/Notification/confirmationTemplate');

const envFile = path.join(__dirname, '../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const recipient = process.env.SMTP_TEST_TO;

test('SMTP réel : envoyer un e-mail HTML de test au destinataire choisi', {
    skip: !recipient ? 'Définir SMTP_TEST_TO pour autoriser un envoi réel à cette adresse.' : false,
    timeout: 60000,
}, async t => {
    assert.ok(validEmail(recipient), 'SMTP_TEST_TO doit contenir une seule adresse e-mail valide.');
    const transport = smtpTransport();
    assert.ok(transport, 'Configurer SMTP_HOST et SMTP_FROM dans Reservio/.env.');
    try {
        await transport.verify();
        const reservation = { _id: 'TEST-SMTP-SANS-RESERVATION', nom: 'Client de test', montant: 2500,
            dateDebut: new Date(Date.now() + 86400000), dateFin: new Date(Date.now() + 90000000) };
        const info = await transport.sendMail({
            from: process.env.SMTP_FROM, to: { address: recipient },
            subject: '[TEST Réservio] Vérification de l’envoi SMTP',
            text: 'Ceci est un test SMTP Réservio. Aucune réservation et aucun paiement réels ne sont créés.',
            html: confirmationTemplate({ recipient: 'client', reservation,
                catalogue: { titre: 'TEST SMTP — aucune réservation réelle' }, client: { nom: 'Client de test' }, partner: { nom: 'Partenaire de test' } }),
        });
        assert.ok(info.accepted?.length, 'Le serveur SMTP doit accepter le destinataire.');
        assert.equal(info.rejected?.length || 0, 0);
        t.diagnostic('Message accepté par le serveur SMTP. Vérifier la réception et les spams ; ce test ne prouve pas la livraison en boîte de réception.');
    } catch (error) {
        // Ne pas exposer les identifiants, les adresses ou la réponse SMTP brute.
        const code = /^[A-Z_]+$/.test(error.code || '') ? error.code : 'ECHEC';
        throw new Error(`Test SMTP échoué (${code}, code SMTP ${Number(error.responseCode) || 'inconnu'}). Vérifier la configuration et les journaux du fournisseur.`);
    } finally { transport.close(); }
});
