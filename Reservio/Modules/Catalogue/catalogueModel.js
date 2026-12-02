const champs = ["titre","description","zone","prix","partenaire","adresse"];

function catalogueData(body = {}) {
    const data = {};
    for (const champ of champs) {
        if (body[champ] !== undefined) data[champ] = body[champ];
    }
    return data;
}

module.exports = { catalogueData };
