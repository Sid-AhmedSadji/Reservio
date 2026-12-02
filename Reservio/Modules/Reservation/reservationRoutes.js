const router = require('express').Router();
const controller = require('./reservationControlers');
const { requirePartner, requirePartnerForStatus } = require('../Partenaire/partenaireAuth');

router.post('/', requirePartner, controller.newReservation);
router.get('/', controller.getReservation);
router.get('/:id', controller.getReservationById);
router.patch('/:id', requirePartnerForStatus, controller.updateReservation);
router.delete('/:id', controller.deleteReservation);

module.exports = router;
