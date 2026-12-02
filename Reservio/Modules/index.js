const router = require('express').Router();

router.use('/partenaire', require('./Partenaire/partenaireRoutes'));
router.use('/auth', require('./Auth/authRoutes'));
const { resourceAccess } = require('./Auth/resourceAccess');
router.use('/catalogue', resourceAccess('catalogue'), require('./Catalogue/catalogueRoutes'));
router.use('/paiement', resourceAccess('paiement'), require('./Paiement/paiementRoutes'));
router.use('/recherche', resourceAccess('recherche'), require('./Recherche/rechercheRoutes'));
router.use('/reservation', resourceAccess('reservation'), require('./Reservation/reservationRoutes'));
router.use('/notification', resourceAccess('notification'), require('./Notification/notificationRoutes'));

module.exports = router;
