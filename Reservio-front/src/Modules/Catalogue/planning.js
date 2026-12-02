export const managesCatalogue = (user, catalogue) => user?.role === 'admin' || (user?.role === 'partenaire' && !!catalogue.partenaireId && catalogue.partenaireId === user._id);
export const canBookCatalogue = (user, catalogue) => !!catalogue.partenaireId && (user?.role === 'usager' || (user?.role === 'partenaire' && managesCatalogue(user, catalogue)));
export function slotLabel(slot) {
    const format = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
    return `${format.format(new Date(slot.debut))} – ${new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short' }).format(new Date(slot.fin))}`;
}
