import { managesCatalogue } from '../Catalogue/planning.js';
export const roleLabels = { admin: 'Administrateur', partenaire: 'Partenaire', usager: 'Usager' };
export const homeFor = role => ({ admin: 'administration', partenaire: 'reservation', usager: 'espace-usager' })[role] || 'connexion';
export const pagesFor = role => role === 'usager' ? ['espace-usager', 'catalogue', 'reservation', 'paiement', 'connexion'] : role === 'admin' ? ['administration', 'dashboard', 'catalogue', 'reservation', 'recherche', 'paiement', 'notification', 'connexion'] : role === 'partenaire' ? ['dashboard', 'catalogue', 'reservation', 'recherche', 'paiement', 'notification', 'connexion'] : ['connexion'];
export function moduleFor(module, user) {
    if (!module) return undefined;
    if (user?.role === 'usager') return {
        ...module, readonly: true, canCreate: ['reservation', 'paiement'].includes(module.key),
        hideActions: ['reservation', 'paiement'].includes(module.key),
        fields: module.key === 'reservation' ? module.fields.filter(field => !['status', 'usagerId'].includes(field.name)) : module.fields,
        label: module.key === 'reservation' ? 'Mes réservations' : module.key === 'paiement' ? 'Mes paiements' : module.label,
        ...(module.key === 'reservation' ? { notice: 'Réservez une offre pour votre compte. Pour payer, ouvrez Mes paiements. La réservation expirera après 15 minutes sans paiement accepté.' } : {}),
    };
    if (module.key === 'reservation' && user?.role !== 'partenaire') return { ...module, canCreate: false, fields: module.fields.filter(field => field.name !== 'status'), notice: 'Les usagers et partenaires peuvent créer une réservation. Seuls les partenaires peuvent changer son statut.' };
    if (module.key === 'catalogue') return { ...module, canManage: row => managesCatalogue(user, row), fields: user?.role === 'admin' ? module.fields : module.fields.filter(field => field.name !== 'partenaireId') };
    return module;
}
