// Pure state machine. Persistence and delivery belong to activities, not workflows.
const terminal = state => ['CONFIRMED', 'CANCELLED', 'EXPIRED'].includes(state);
function decide(saga, reply, now = Date.now()) {
    const expired = now >= Date.parse(saga.deadlineAt);
    switch (saga.state) {
    case 'WAIT_PAYMENT':
        if (saga.cancelRequested || expired) return { state: expired ? 'EXPIRED' : 'CANCELLED', release: true, event: 'ReservationAnnulee', reason: expired ? 'Délai de paiement dépassé.' : 'Annulation demandée.' };
        if (saga.paymentRequested) return { state: 'DEBIT_PENDING', command: 'DebiterClient' };
        break;
    case 'DEBIT_PENDING':
        if (reply?.type === 'PaiementRefuse') return { state: 'CANCELLED', release: true, event: 'ReservationAnnulee', reason: 'Paiement refusé.' };
        if (saga.cancelRequested || expired) return { state: 'REFUND_PENDING', command: 'RembourserClient', reason: 'Paiement non confirmé avant échéance : remboursement ou neutralisation du débit.' };
        if (reply?.type === 'PaiementAccepte') return { state: 'PARTNER_PENDING', command: 'ConfirmerSejour', paid: true };
        break;
    case 'PARTNER_PENDING':
        if (reply?.type === 'SejourRefuseParPartenaire') return { state: 'REFUND_PENDING', command: 'RembourserClient', reason: 'Séjour refusé par le partenaire.' };
        if (reply?.type === 'SejourConfirmeParPartenaire') {
            if (saga.cancelRequested) return { state: 'PARTNER_CANCEL_PENDING', command: 'AnnulerSejour' };
            return { state: 'CONFIRMED', event: 'ReservationConfirmee' };
        }
        // A timeout is not proof of a refusal: keep the hold until the partner
        // acknowledges its durable result, even if it recovers after 15 minutes.
        break;
    case 'CONFIRMED':
        if (saga.cancelRequested) return { state: 'PARTNER_CANCEL_PENDING', command: 'AnnulerSejour' };
        break;
    case 'PARTNER_CANCEL_PENDING':
        if (reply?.type === 'SejourAnnuleParPartenaire') return { state: 'REFUND_PENDING', command: 'RembourserClient' };
        break;
    case 'REFUND_PENDING':
        if (reply?.type === 'PaiementRembourse') return { state: 'CANCELLED', release: true, event: 'ReservationAnnulee' };
        break;
    }
    return null;
}
module.exports = { decide, terminal };
