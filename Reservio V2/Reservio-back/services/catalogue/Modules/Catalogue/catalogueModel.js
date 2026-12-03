const champs = ["titre","description","zone","prix","partenaire","adresse"];

function catalogueData(body = {}) {
    const data = {};
    if (body.imageVille !== undefined) {
        if (!['none', 'paris', 'lyon', 'marseille', 'bordeaux', 'nice', 'toulouse'].includes(body.imageVille)) {
            throw Object.assign(new Error('Choisissez une photo de ville proposée dans le catalogue.'), { status: 400 });
        }
        data.imageVille = body.imageVille;
    }
    for (const champ of champs) {
        if (body[champ] !== undefined) data[champ] = body[champ];
    }
    return data;
}

module.exports = { catalogueData };
