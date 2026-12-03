const router = require('express').Router();
const controller = require('./notificationControlers');

router.post('/', controller.newNotification);
router.get('/', controller.getNotification);
router.get('/:id', controller.getNotificationById);

module.exports = router;
