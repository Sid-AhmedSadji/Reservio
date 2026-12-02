const router = require('express').Router();
const controller = require('./reservationControlers');

router.post('/', controller.newReservation);
router.get('/', controller.getReservation);
router.get('/:id', controller.getReservationById);
router.patch('/:id', controller.updateReservation);
router.delete('/:id', controller.deleteReservation);

module.exports = router;
