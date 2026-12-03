const { createService, startService } = require('../../shared/runtime');
const { send, decode } = require('../../shared/rpc');
const { resourceAccess } = require('../../shared/resourceAccess');
const db = require('./Modules/db');
const { initializeEmails, startEmailWorker, queueConfirmation } = require('./Modules/Notification/confirmationEmails');
const app = createService('notifications');
app.use('/API/V1/notification', resourceAccess('notification'), require('./Modules/Notification/notificationRoutes'));
app.post('/internal/confirmations', async (req, res) => {
    const snapshot = decode(req);
    if (!snapshot?.reservation?._id || !snapshot.reservation.paidAt || !snapshot.reservation.confirmationEmailPending) {
        return res.status(400).json({ message: 'Confirmation invalide.' });
    }
    await queueConfirmation(db.getDb(), snapshot.reservation, snapshot);
    send(res, { queued: true });
});
startService('notifications', app, initializeEmails, startEmailWorker).catch(error => { console.error(error.message); process.exitCode = 1; });
