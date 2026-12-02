const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const notificationService = require('./notificationService');

const notifications = () => getDb().collection('notifications');

async function newNotification(req, res) {
    const { destinataire, sujet, message, scenario = 'envoye' } = req.body || {};
    if (![destinataire, sujet, message].every((value) => typeof value === 'string' && value.trim()) ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destinataire)) {
        return res.status(400).json({ message: 'Un destinataire e-mail, un sujet et un message sont nécessaires.' });
    }
    if (!['envoye', 'refuse', 'indisponible'].includes(scenario)) {
        return res.status(400).json({ message: 'Scénarios : envoye, refuse, indisponible.' });
    }
    const notification = await notificationService.envoyerNotification({ destinataire, sujet, message, scenario });
    if (notification.erreur) return res.status(503).json({ message: notification.erreur });

    await notifications().insertOne(notification);
    res.status(notification.statut === 'refuse' ? 422 : 201)
        .location(`${req.baseUrl}/${notification._id}`).json(notification);
}

async function getNotification(req, res) {
    res.json(await notifications().find().toArray());
}

async function getNotificationById(req, res) {
    const notification = await notifications().findOne({ _id: new ObjectId(req.params.id) });
    if (!notification) return res.status(404).json({ message: 'Notification introuvable.' });
    res.json(notification);
}

module.exports = { newNotification, getNotification, getNotificationById };
