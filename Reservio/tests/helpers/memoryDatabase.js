const { ObjectId } = require('mongodb');
const equal = (a, b) => a instanceof Date || b instanceof Date ? Number(a) === Number(b) : String(a) === String(b);
function matches(doc, filter = {}) {
    return Object.entries(filter).every(([key, expected]) => {
        if (key === '$or') return expected.some(part => matches(doc, part));
        const actual = doc[key];
        if (expected && typeof expected === 'object' && !(expected instanceof ObjectId) && !(expected instanceof Date)) {
            return Object.entries(expected).every(([op, value]) => {
                if (op === '$exists') return (actual !== undefined) === value;
                if (op === '$type') return value === 'string' && typeof actual === 'string';
                if (op === '$ne') return !equal(actual, value);
                if (op === '$in') return value.some(item => equal(actual, item));
                if (op === '$gt') return actual > value;
                if (op === '$gte') return actual >= value;
                if (op === '$lt') return actual < value;
                if (op === '$lte') return actual <= value;
                if (op === '$not') return !matches({ value: actual }, { value });
                if (op === '$elemMatch') return Array.isArray(actual) && actual.some(item => matches(item, value));
                return equal(actual?.[op], value);
            });
        }
        return equal(actual, expected);
    });
}
function createMemoryDatabase() {
    const tables = new Map();
    const indexes = new Map();
    const table = name => { if (!tables.has(name)) tables.set(name, new Map()); return tables.get(name); };
    function checkUnique(name, doc, except) {
        for (const existing of table(name).values()) {
            if (String(existing._id) === String(except)) continue;
            if ((name === 'partenaires' && (existing.email === doc.email || (doc.bootstrapKey && existing.bootstrapKey === doc.bootstrapKey))) ||
                (name === 'reservations' && doc.bookingKey && existing.bookingKey === doc.bookingKey)) throw Object.assign(new Error('Duplicate key'), { code: 11000 });
        }
    }
    const database = { collection(name) {
        const data = table(name);
        return {
            async createIndex(keys, options = {}) { indexes.set(`${name}:${options.name || JSON.stringify(keys)}`, { keys, options }); return options.name; },
            async insertOne(doc) { const _id = doc._id || new ObjectId(); checkUnique(name, doc); data.set(String(_id), { ...doc, ...(doc.creneaux ? { creneaux: [...doc.creneaux] } : {}), _id }); return { insertedId: _id }; },
            async findOne(filter) { return [...data.values()].find(doc => matches(doc, filter)) || null; },
            find(filter = {}) { let limit = Infinity; return { limit(value) { limit = value; return this; }, toArray: async () => [...data.values()].filter(doc => matches(doc, filter)).slice(0, limit) }; },
            async updateOne(filter, update, options = {}) {
                const doc = [...data.values()].find(item => matches(item, filter));
                if (!doc) {
                    if (options.upsert) { const _id = new ObjectId(); data.set(String(_id), { ...filter, ...update.$setOnInsert, ...update.$set, _id }); }
                    return { matchedCount: 0 };
                }
                Object.assign(doc, update.$set);
                for (const key of Object.keys(update.$unset || {})) delete doc[key];
                return { matchedCount: 1 };
            },
            async findOneAndUpdate(filter, update) {
                const doc = [...data.values()].find(item => matches(item, filter));
                if (!doc) return null;
                const next = { ...doc, ...update.$set };
                for (const key of Object.keys(update.$unset || {})) delete next[key];
                for (const [key, value] of Object.entries(update.$push || {})) next[key] = [...(next[key] || []), value];
                checkUnique(name, next, doc._id);
                for (const key of Object.keys(doc)) delete doc[key]; Object.assign(doc, next);
                return doc;
            },
            async deleteOne(filter) { const doc = [...data.values()].find(item => matches(item, filter)); return { deletedCount: doc ? Number(data.delete(String(doc._id))) : 0 }; },
            async deleteMany(filter) { let deletedCount = 0; for (const [id, doc] of data) if (matches(doc, filter)) { data.delete(id); deletedCount++; } return { deletedCount }; },
        };
    } };
    return { database, tables, indexes, docs: name => [...table(name).values()] };
}
module.exports = { createMemoryDatabase, matches };
