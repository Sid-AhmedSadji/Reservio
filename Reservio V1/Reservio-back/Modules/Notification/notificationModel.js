const { ObjectId } = require('mongodb');

function notificationRequest(body = {}) {
    const { destinataire, sujet, message, scenario = 'envoye', reservationId } = body;
    if (![destinataire, sujet, message].every(value => typeof value === 'string' && value.trim()) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinataire)) {
        throw Object.assign(new Error('Un e-mail, un sujet et un message sont obligatoires.'), { status: 400 });
    }
    if (!['envoye', 'refuse', 'indisponible'].includes(scenario)) {
        throw Object.assign(new Error('Scénario invalide.'), { status: 400 });
    }
    const data = { destinataire, sujet, message, scenario };
    if (reservationId !== undefined) {
        if (typeof reservationId !== 'string' || !ObjectId.isValid(reservationId)) {
            throw Object.assign(new Error('Identifiant MongoDB invalide.'), { status: 400 });
        }
        data.reservationId = new ObjectId(reservationId);
    }
    return data;
}

module.exports = { notificationRequest };
