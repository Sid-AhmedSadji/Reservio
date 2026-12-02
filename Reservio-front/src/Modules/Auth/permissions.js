export const roleLabels = { admin: 'Administrateur', partenaire: 'Partenaire', usager: 'Usager' };
export const homeFor = role => ({ admin: 'administration', partenaire: 'reservation', usager: 'espace-usager' })[role] || 'connexion';
export const pagesFor = role => role === 'usager' ? ['espace-usager', 'catalogue', 'reservation', 'paiement', 'connexion'] : role === 'admin' ? ['administration', 'dashboard', 'catalogue', 'reservation', 'recherche', 'paiement', 'notification', 'connexion'] : role === 'partenaire' ? ['dashboard', 'catalogue', 'reservation', 'recherche', 'paiement', 'notification', 'connexion'] : ['connexion'];
export function moduleFor(module, user) {
    if (!module) return undefined;
    if (user?.role === 'usager') return { ...module, readonly: true, canCreate: module.key === 'paiement', label: module.key === 'reservation' ? 'Mes réservations' : module.key === 'paiement' ? 'Mes paiements' : module.label };
    if (module.key === 'reservation' && user?.role !== 'partenaire') return { ...module, canCreate: false, fields: module.fields.filter(field => field.name !== 'status'), notice: 'Seuls les partenaires peuvent créer une réservation et changer son statut.' };
    return module;
}
