const router = require('express').Router();

router.use('/catalogue', require('./Catalogue/catalogueRoutes'));
router.use('/paiement', require('./Paiement/paiementRoutes'));
router.use('/recherche', require('./Recherche/rechercheRoutes'));
router.use('/reservation', require('./Reservation/reservationRoutes'));
router.use('/notification', require('./Notification/notificationRoutes'));

module.exports = router;
