const { ObjectId } = require('mongodb');
function parseSlot(body = {}, now = new Date()) {
    const dates = ['debut', 'fin'].map(key => {
        const value = body[key];
        if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw Object.assign(new Error('Dates ISO avec fuseau horaire obligatoires.'), { status: 400 });
        return new Date(value);
    });
    if (dates[0] <= now || dates[1] <= dates[0]) throw Object.assign(new Error('Le créneau doit être futur, avec une fin après le début.'), { status: 400 });
    return { _id: new ObjectId(), debut: dates[0], fin: dates[1] };
}
module.exports = { parseSlot };
