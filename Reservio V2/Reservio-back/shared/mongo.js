const { MongoClient } = require('mongodb');
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 });
let db;
async function connect() { await client.connect(); db = client.db(process.env.MONGODB_DB_NAME); return db; }
async function relay(collection, send) {
    for (const row of await collection.find({ 'pendingEvents.0': { $exists: true } }).limit(30).toArray()) {
        for (const event of row.pendingEvents) {
            await send(event);
            await collection.updateOne({ _id: row._id }, { $pull: { pendingEvents: { id: event.id } } });
        }
    }
}
module.exports = { connect, relay, client, getDb: () => db };
