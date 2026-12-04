const mongo = require('./mongo');

const collection = name => mongo.getDb().collection(name);
const options = session => session ? { session } : {};
const documentId = (kind, id) => `${kind}:${id}`;

async function initialize() {
    const db = await mongo.connect();
    for (const name of ['documents', 'occupied_slots', 'inbox', 'outbox', 'locks']) {
        try { await db.createCollection(name); }
        catch (error) { if (error.code !== 48) throw error; }
    }
    await collection('documents').createIndex({ kind: 1 });
    await collection('occupied_slots').createIndex({ reservationId: 1 });
    await collection('outbox').createIndex({ publishedAt: 1, createdAt: 1 });
}

async function transaction(work) {
    // withTransaction retries write conflicts. A concurrent first insert can
    // also produce a duplicate key: start a fresh snapshot in that case.
    for (let attempt = 0; ; attempt++) {
        const session = mongo.client.startSession();
        try {
            return await session.withTransaction(() => work(session), {
                readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
            });
        } catch (error) {
            if (error.code !== 11000 || error.status === 409 || attempt >= 3) throw error;
        } finally { await session.endSession(); }
    }
}

async function get(session, kind, id, lock = false) {
    const filter = { _id: documentId(kind, id) };
    const row = lock && session
        ? await collection('documents').findOneAndUpdate(filter, { $inc: { version: 1 } }, { ...options(session), returnDocument: 'after' })
        : await collection('documents').findOne(filter, options(session));
    return row?.data;
}
const put = (session, kind, value) => collection('documents').updateOne(
    { _id: documentId(kind, value._id) }, { $set: { kind, data: value } }, { ...options(session), upsert: true });
const all = async kind => (await collection('documents').find({ kind }).sort({ _id: 1 }).toArray()).map(row => row.data);
const emit = (session, message) => collection('outbox').updateOne({ _id: message.id },
    { $setOnInsert: { message, createdAt: new Date(), publishedAt: null } }, { ...options(session), upsert: true });

async function occupy(session, booking) {
    try { await collection('occupied_slots').insertOne({ _id: booking.bookingKey, reservationId: booking._id, catalogueId: booking.catalogueId, creneauId: booking.creneauId }, options(session)); }
    catch (error) { if (error.code === 11000) { error.status = 409; error.message = 'Ce créneau est déjà réservé.'; } throw error; }
}
const release = (session, id) => collection('occupied_slots').deleteMany({ reservationId: id }, options(session));
const occupied = id => collection('occupied_slots').find({ catalogueId: id }, { projection: { _id: 0, creneauId: 1 } }).toArray();
// Serialize debit/refund commands even before the first payment exists.
const lock = (session, kind, id) => collection('locks').updateOne({ _id: documentId(kind, id) }, { $inc: { version: 1 } }, { ...options(session), upsert: true });

async function consume(message, handler) {
    return transaction(async session => {
        const result = await collection('inbox').updateOne({ _id: message.id }, { $setOnInsert: { receivedAt: new Date() } }, { session, upsert: true });
        if (result.upsertedCount) await handler(session, message);
    });
}
async function publish(send) {
    for (const row of await collection('outbox').find({ publishedAt: null }).sort({ createdAt: 1 }).limit(30).toArray()) {
        // Kafka delivery is at least once. If acknowledgement is lost, the
        // event keeps its id and the consumer's inbox deduplicates the replay.
        await send(row.message);
        await collection('outbox').updateOne({ _id: row._id }, { $set: { publishedAt: new Date() } });
    }
}
const ping = () => mongo.getDb().command({ ping: 1 });
const close = () => mongo.client.close();
module.exports = { initialize, transaction, get, put, all, emit, consume, publish, occupy, release, occupied, lock, ping, close };
