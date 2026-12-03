const router = require('express').Router();
const controller = require('./partenaireControlers');
const { requirePartner } = require('./partenaireAuth');
router.post('/connexion', controller.loginLimit, controller.connexion);
router.get('/session', requirePartner, controller.session);
router.post('/deconnexion', requirePartner, controller.deconnexion);
module.exports = router;
