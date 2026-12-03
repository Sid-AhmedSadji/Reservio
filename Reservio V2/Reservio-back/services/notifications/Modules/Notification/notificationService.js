const { randomUUID } = require('node:crypto');
const { setTimeout } = require('node:timers/promises');

// Simulation locale : aucun e-mail n'est réellement envoyé.
async function envoyerNotification({ destinataire, sujet, message, scenario = 'envoye' }) {
    await setTimeout(100);
    if (scenario === 'indisponible') {
        return { erreur: 'Le service de notification simulé est indisponible.' };
    }
    return {
        reference: `sim_${randomUUID()}`,
        prestataire: 'email_simule',
        destinataire,
        sujet,
        message,
        statut: scenario === 'refuse' ? 'refuse' : 'envoye',
    };
}

module.exports = { envoyerNotification };
