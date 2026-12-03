const { randomUUID } = require('node:crypto');
const { setTimeout } = require('node:timers/promises');

// Simulation locale d'un prestataire : aucun appel à Stripe, aucun débit réel.
async function creerPaiement({ montant, devise, scenario = 'accepte' }) {
    await setTimeout(100);

    if (scenario === 'indisponible') {
        return { erreur: 'Le service de paiement simulé est indisponible.' };
    }

    return {
        reference: `sim_${randomUUID()}`,
        prestataire: 'stripe_simule',
        montant,
        devise,
        statut: scenario === 'refuse' ? 'refuse' : 'accepte',
    };
}

module.exports = { creerPaiement };
