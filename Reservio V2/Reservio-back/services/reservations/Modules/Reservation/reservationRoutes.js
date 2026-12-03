const router = require('express').Router();
const controller = require('./reservationControlers');
const { requirePartnerForStatus } = require('../../../../shared/partnerAuth');
const { allowRoles } = require('../../../../shared/authMiddleware');

router.post('/', allowRoles('partenaire', 'usager'), controller.newReservation);
router.get('/', controller.getReservation);
router.get('/:id', controller.getReservationById);
router.patch('/:id', requirePartnerForStatus, controller.updateReservation);
router.delete('/:id', controller.deleteReservation);

module.exports = router;
