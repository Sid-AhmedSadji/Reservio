const router = require('express').Router();
const controller = require('./paiementControlers');

router.post('/', controller.newPaiement);
router.get('/', controller.getPaiement);
router.get('/:id', controller.getPaiementById);
router.patch('/:id', controller.updatePaiement);
router.delete('/:id', controller.deletePaiement);

module.exports = router;
