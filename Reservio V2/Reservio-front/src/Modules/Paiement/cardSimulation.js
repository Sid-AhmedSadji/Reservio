import { reservationCountdown } from '../Reservation/countdown.js';

export const TEST_CARDS = [
    { number: '4242 4242 4242 4242', scenario: 'accepte', label: 'Paiement accepté' },
    { number: '4000 0000 0000 0002', scenario: 'refuse', label: 'Carte refusée' },
    { number: '4000 0000 0000 9995', scenario: 'indisponible', label: 'Service indisponible' },
];
export const formatCardNumber = value => value.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim();
export function validateTestCard({ holder, number, expiry, cvc }, now = new Date()) {
    if (!holder.trim()) throw new Error('Saisissez un nom fictif de titulaire.');
    const card = TEST_CARDS.find(item => item.number.replace(/ /g, '') === number.replace(/ /g, ''));
    if (!card) throw new Error('Utilisez uniquement l’un des numéros de test proposés.');
    const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
    if (!match || new Date(2000 + Number(match[2]), Number(match[1]), 1) <= now) throw new Error('Saisissez une date future au format MM/AA.');
    if (!/^\d{3}$/.test(cvc)) throw new Error('Le cryptogramme fictif doit contenir 3 chiffres.');
    return card.scenario;
}
export function paymentAmount(reservation, catalogue) {
    if (Number.isSafeInteger(reservation?.montant) && reservation.montant > 0) return reservation.montant;
    const offer = catalogue.find(item => item._id === reservation?.catalogueId);
    if (!offer || offer.prix === '' || offer.prix == null) return null;
    const amount = Math.round(Number(offer.prix) * 100);
    return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}
export function buildSimulatedPayment(reservation, catalogue, paiements, card, now = new Date()) {
    if (!reservation) throw new Error('Cette réservation est introuvable ou a expiré.');
    if (reservation.status === 'annulee') throw new Error('Cette réservation est annulée.');
    const state = reservationCountdown(reservation, now.getTime(), paiements).state;
    if (state === 'paid') throw new Error('Cette réservation est déjà payée.');
    if (state === 'expired') throw new Error('Le délai de paiement de cette réservation est écoulé.');
    const montant = paymentAmount(reservation, catalogue);
    if (montant === null) throw new Error('Le prix de cette offre est indisponible ou invalide. Contactez un partenaire.');
    const scenario = validateTestCard(card, now);
    const offer = catalogue.find(item => item._id === reservation.catalogueId);
    // Liste explicite : aucune donnée de carte ne quitte le navigateur.
    return { reservationId: reservation._id, titre: offer?.titre || 'Réservation', montant, devise: 'EUR', scenario, date: now.toISOString() };
}
