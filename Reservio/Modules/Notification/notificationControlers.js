const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const notificationService = require('./notificationService');
const { notificationRequest } = require('./notificationModel');

const notifications = () => getDb().collection('notifications');

async function newNotification(req, res) {
    const demande = notificationRequest(req.body);
    if (demande.reservationId) {
        const reference = await getDb().collection('reservations').findOne({ _id: demande.reservationId });
        if (!reference) return res.status(400).json({ message: 'Référence vers reservations introuvable.' });
    }
    const notification = await notificationService.envoyerNotification(demande);
    if (notification.erreur) return res.status(503).json({ message: notification.erreur });

    if (demande.reservationId) notification.reservationId = demande.reservationId;
    const { insertedId } = await notifications().insertOne(notification);
    notification._id = insertedId;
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
