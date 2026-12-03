const { existsSync } = require('node:fs');
const path = require('node:path');

const envPath = path.join(__dirname, '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const express = require('express');
const { BSON } = require('mongodb');
const routes = require('./Modules/index.js');
const { connectToMongoDB, disconnectFromMongoDB, getDb } = require('./Modules/db');
const catalogueCache = require('./Modules/Catalogue/catalogueCache');

const { initializeExpiration } = require('./Modules/Reservation/reservationExpiration');
const { initializePartners } = require('./Modules/Partenaire/partenaireModel');
const { initializeBookings } = require('./Modules/Reservation/bookingService');
const { initializeEmails, startEmailWorker } = require('./Modules/Notification/confirmationEmails');

const app = express();
const PORT = process.env.PORT || 3000;
let server;
let startupPromise;
let shutdownPromise;
let stopEmailWorker;

app.use(express.json());
app.get('/', (req, res) => {
    res.json({ message: 'Bienvenue sur Réservio API' });
});
app.use('/API/V1/', routes);
app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof BSON.BSONError) {
        return res.status(400).json({ message: 'Identifiant MongoDB invalide.' });
    }
    if (error.status === 400) {
        return res.status(400).json({ message: error.type === 'entity.parse.failed' ? 'Corps JSON invalide.' : error.message });
    }
    console.error('Erreur lors du traitement de la requête :', error.message);
    return res.status(500).json({ message: 'Une erreur interne est survenue.' });
});

function startServer() {
    if (!startupPromise) {
        startupPromise = (async () => {
            try {
                await connectToMongoDB();
                await initializeExpiration(getDb());
                await initializeBookings(getDb());
                await initializePartners(getDb());
                await initializeEmails(getDb());
                await new Promise((resolve, reject) => {
                    server = app.listen(PORT);
                    server.once('error', reject);
                    server.once('listening', resolve);
                });
                console.log(`Serveur démarré sur le port ${server.address().port}`);
                stopEmailWorker = startEmailWorker(getDb());
                return server;
            } catch (error) {
                await catalogueCache.close();
                await disconnectFromMongoDB();
                throw error;
            }
        })();
    }
    return startupPromise;
}

function stopServer() {
    if (!shutdownPromise) {
        shutdownPromise = (async () => {
            try {
                await startupPromise;
            } catch {
                return; // Le démarrage a déjà fermé le client MongoDB.
            }
            try {
                if (server && server.listening) {
                    await new Promise((resolve, reject) => {
                        // Laisser les requêtes se terminer, avec une limite de 10 secondes.
                        const timeout = setTimeout(() => server.closeAllConnections(), 10000);
                        timeout.unref();
                        server.close((error) => {
                            clearTimeout(timeout);
                            if (error) reject(error);
                            else resolve();
                        });
                    });
                }
            } finally {
                if (stopEmailWorker) await stopEmailWorker();
                await catalogueCache.close();
                await disconnectFromMongoDB();
            }
        })();
    }
    return shutdownPromise;
}

if (require.main === module) {
    const shutdown = () => {
        stopServer().catch((error) => {
            console.error('Erreur lors de l’arrêt du serveur :', error.message);
            process.exitCode = 1;
        });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    startServer().catch((error) => {
        console.error('Impossible de démarrer le serveur :', error.message);
        process.exitCode = 1;
    });
}

module.exports = { app, startServer, stopServer };
