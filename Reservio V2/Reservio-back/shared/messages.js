const types = {
    DebiterClient: ['command', 'payments'], RembourserClient: ['command', 'payments'],
    ConfirmerSejour: ['command', 'partners'], AnnulerSejour: ['command', 'partners'],
    PaiementAccepte: ['event', 'payments'], PaiementRefuse: ['event', 'payments'], PaiementRembourse: ['event', 'payments'],
    SejourConfirmeParPartenaire: ['event', 'partners'], SejourRefuseParPartenaire: ['event', 'partners'],
    SejourAnnuleParPartenaire: ['event', 'partners'],
    ReservationDemandee: ['event', 'reservations'], ReservationConfirmee: ['event', 'reservations'], ReservationAnnulee: ['event', 'reservations'],
    OffrePubliee: ['event', 'offers'],
};
function message(type, aggregateId, payload, { id, correlationId = aggregateId, causationId } = {}) {
    if (!types[type]) throw new Error('Type de message inconnu.');
    const [kind, domain] = types[type];
    return { id: id || `${aggregateId}:${type}`, type, kind, version: 1, aggregateId, correlationId, causationId,
        occurredAt: new Date().toISOString(), topic: `reservio.${domain}.${kind === 'command' ? 'commands' : 'events'}`, payload };
}
function validate(value) {
    if (!value || !types[value.type] || value.version !== 1 || typeof value.id !== 'string' || !value.id || value.id.length > 200 || typeof value.aggregateId !== 'string' || !value.aggregateId || typeof value.correlationId !== 'string' || !Number.isFinite(Date.parse(value.occurredAt)) || !value.payload || typeof value.payload !== 'object') throw new Error('Enveloppe événementielle invalide.');
    const [kind, domain] = types[value.type];
    if (value.kind !== kind || value.topic !== `reservio.${domain}.${kind === 'command' ? 'commands' : 'events'}`) throw new Error('Destination de message invalide.');
    return value;
}
module.exports = { message, validate, topics: [...new Set(Object.values(types).map(([kind, domain]) => `reservio.${domain}.${kind === 'command' ? 'commands' : 'events'}`))] };
