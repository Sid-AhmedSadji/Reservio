const { rpc } = require('../../../../shared/rpc');
const { ObjectId } = require('mongodb');
const { getDb } = require('../db');
const notificationService = require('./notificationService');
const { ownFilter, isOwn } = require('../../../../shared/authMiddleware');
const { canAccessReservation } = require('../../../../shared/ownership');
const { notificationRequest } = require('./notificationModel');

const notifications = () => getDb().collection('notifications');

async function newNotification(req, res) {
    const demande = notificationRequest(req.body);
    let partenaireId = req.utilisateur.role === 'partenaire' ? req.utilisateur._id : undefined;
    if (demande.reservationId) {
        const reference = await rpc('reservations', '/bookings/' + demande.reservationId);
        if (reference && !await canAccessReservation(req, reference)) return res.status(404).json({ message: 'Reservation introuvable.' });
        if (reference?.partenaireId) partenaireId = reference.partenaireId;
        if (!reference) return res.status(400).json({ message: 'Référence vers reservations introuvable.' });
    }
    const notification = await notificationService.envoyerNotification(demande);
    if (notification.erreur) return res.status(503).json({ message: notification.erreur });

    if (partenaireId) notification.partenaireId = partenaireId;
    if (demande.reservationId) notification.reservationId = demande.reservationId;
    const { insertedId } = await notifications().insertOne(notification);
    notification._id = insertedId;
    res.status(notification.statut === 'refuse' ? 422 : 201)
        .location(`${req.baseUrl}/${notification._id}`).json(notification);
}

async function getNotification(req, res) {
    res.json(await notifications().find(ownFilter(req)).toArray());
}

async function getNotificationById(req, res) {
    const notification = await notifications().findOne({ _id: new ObjectId(req.params.id) });
    if (!notification || !isOwn(req, notification)) return res.status(404).json({ message: 'Notification introuvable.' });
    res.json(notification);
}

module.exports = { newNotification, getNotification, getNotificationById };
