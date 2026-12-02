const { MongoClient } = require('mongodb');

let client;
let connectionPromise;
let database;

// Tous les appels partagent le même client et la même connexion en cours.
async function connectToMongoDB() {
    if (!connectionPromise) {
        if (!process.env.MONGODB_URI) {
            throw new Error('La variable MONGODB_URI est obligatoire.');
        }
        client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
        connectionPromise = client.connect().then(() => {
            database = client.db(process.env.MONGODB_DB_NAME || 'reservio');
            return client;
        });
    }
    return connectionPromise;
}

function getDb() {
    if (!database) throw new Error('MongoDB doit être connecté avant de traiter les requêtes.');
    return database;
}

async function disconnectFromMongoDB() {
    if (!client) return;
    try {
        // Attendre également une tentative de connexion encore en cours.
        await connectionPromise;
    } catch {
        // Même une connexion échouée doit libérer les ressources du client.
    }
    try {
        await client.close();
    } finally {
        database = undefined;
        connectionPromise = undefined;
        client = undefined;
    }
}

module.exports = { connectToMongoDB, getDb, disconnectFromMongoDB };
