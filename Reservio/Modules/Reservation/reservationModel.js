const { ObjectId } = require('mongodb');

const champs = ["nom","numeroTelephone","status","description"];

function reservationData(body = {}) {
    const data = {};
    if (body.status !== undefined && !['en_attente', 'confirmee', 'annulee'].includes(body.status)) {
        throw Object.assign(new Error('Statut de réservation invalide.'), { status: 400 });
    }
    for (const champ of champs) {
        if (body[champ] !== undefined) data[champ] = body[champ];
    }
    if (body.catalogueId !== undefined) {
        if (typeof body.catalogueId !== 'string' || !ObjectId.isValid(body.catalogueId)) {
            throw Object.assign(new Error('Identifiant MongoDB invalide.'), { status: 400 });
        }
        data.catalogueId = new ObjectId(body.catalogueId);
    }
    return data;
}

module.exports = { reservationData };
