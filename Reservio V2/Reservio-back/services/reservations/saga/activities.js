const store = require('../../../shared/store');
const { message } = require('../../../shared/messages');
const { decide, terminal } = require('./state');

async function tick(id) {
    return store.transaction(async tx => {
        const saga = await store.get(tx, 'saga', id, true);
        if (!saga) return { done: true };
        const booking = await store.get(tx, 'reservation', id, true);
        const reply = saga.commandId ? await store.get(tx, 'reply', saga.commandId) : null;
        const transition = decide(saga, reply);
        if (transition) {
            saga.state = transition.state; saga.updatedAt = new Date().toISOString();
            saga.history.push({ state: saga.state, at: saga.updatedAt, cause: reply?.type || transition.reason || 'commande' });
            if (transition.reason) saga.reason = transition.reason;
            if (transition.paid) { saga.debitAt = new Date().toISOString(); delete booking.expiresAt; }
            if (transition.release) {
                await store.release(tx, id);
                booking.status = 'annulee'; delete booking.expiresAt; delete booking.bookingKey;
            }
            if (saga.state === 'CONFIRMED') { booking.status = 'confirmee'; booking.paidAt = saga.debitAt; }
            booking.sagaState = saga.state;
            if (transition.command) {
                saga.commandId = `${id}:${transition.command}`;
                await store.emit(tx, message(transition.command, id, {
                    reservationId: id, montant: booking.montant, devise: 'EUR', scenario: saga.paymentScenario || 'accepte',
                    catalogueId: booking.catalogueId, creneauId: booking.creneauId, partenaireId: booking.partenaireId,
                    usagerId: booking.usagerId, dateDebut: booking.dateDebut, dateFin: booking.dateFin,
                }, { id: saga.commandId, correlationId: id, causationId: reply?.id }));
            }
            if (transition.event) {
                await store.emit(tx, message(transition.event, id, { reservation: booking, reason: saga.reason }, {
                    id: `${id}:${transition.event}`, correlationId: id, causationId: reply?.id,
                }));
            }
            await store.put(tx, 'reservation', booking); await store.put(tx, 'saga', saga);
        }
        return { done: terminal(saga.state), state: saga.state };
    });
}
module.exports = { tick };
