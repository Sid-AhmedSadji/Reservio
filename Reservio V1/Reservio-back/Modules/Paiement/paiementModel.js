const { ObjectId } = require('mongodb');

const champs = ["titre","description"];

function paiementData(body = {}, { partial = false } = {}) {
    const data = {};
    for (const champ of champs) {
        if (body[champ] !== undefined) data[champ] = body[champ];
    }
    if (body.date !== undefined) {
        data.date = new Date(body.date);
        if (typeof body.date !== 'string' || Number.isNaN(data.date.getTime())) {
            throw Object.assign(new Error('Date invalide.'), { status: 400 });
        }
    }
    if (!partial && body.reservationId !== undefined) {
        if (typeof body.reservationId !== 'string' || !ObjectId.isValid(body.reservationId)) {
            throw Object.assign(new Error('Identifiant MongoDB invalide.'), { status: 400 });
        }
        data.reservationId = new ObjectId(body.reservationId);
    }
    return data;
}

function paiementRequest(body = {}) {
    const data = paiementData(body);
    // Ancien nom accepté en entrée uniquement : un seul montant est enregistré.
    const montant = body.montant ?? body.somme;
    if (body.montant !== undefined && body.somme !== undefined && body.montant !== body.somme) {
        throw Object.assign(new Error('somme et montant doivent avoir la même valeur.'), { status: 400 });
    }
    const { devise = 'EUR', scenario = 'accepte' } = body;
    if (!Number.isSafeInteger(montant) || montant <= 0) {
        throw Object.assign(new Error('Le montant doit être un entier positif en centimes.'), { status: 400 });
    }
    if (devise !== 'EUR' || !['accepte', 'refuse', 'indisponible'].includes(scenario)) {
        throw Object.assign(new Error('Devise attendue : EUR. Scénarios : accepte, refuse, indisponible.'), { status: 400 });
    }
    return { data, montant, devise, scenario };
}

module.exports = { paiementData, paiementRequest };
