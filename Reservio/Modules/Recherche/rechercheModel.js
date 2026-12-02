const champs = ["titre","zone"];

function rechercheData(body = {}) {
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
    return data;
}

module.exports = { rechercheData };
