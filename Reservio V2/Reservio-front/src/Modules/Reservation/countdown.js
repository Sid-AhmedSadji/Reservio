export function reservationCountdown(reservation, now = Date.now(), paiements = []) {
    if (['CANCELLED', 'EXPIRED'].includes(reservation.sagaState)) return { state: 'expired', label: reservation.sagaState === 'EXPIRED' ? 'Expirée' : 'Annulée', seconds: null };
    if (reservation.sagaState && !['WAIT_PAYMENT', 'CONFIRMED'].includes(reservation.sagaState)) return { state: 'processing', label: reservation.sagaState.includes('REFUND') ? 'Remboursement en cours' : 'Confirmation en cours', seconds: null };
    const paid = !!reservation.paidAt || reservation.paiementAccepte?.statut === 'accepte' ||
        paiements.some(payment => payment.reservationId === reservation._id && payment.statut === 'accepte');
    if (paid) return { state: 'paid', label: 'Payée', seconds: null };
    if (!reservation.expiresAt) return { state: 'none', label: 'Sans échéance', seconds: null };
    const deadline = new Date(reservation.expiresAt).getTime();
    if (!Number.isFinite(deadline)) return { state: 'none', label: 'Échéance inconnue', seconds: null };
    const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
    if (seconds === 0) return { state: 'expired', label: 'Expirée', seconds: 0 };
    const label = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    return { state: seconds <= 120 ? 'urgent' : 'pending', label, seconds };
}
