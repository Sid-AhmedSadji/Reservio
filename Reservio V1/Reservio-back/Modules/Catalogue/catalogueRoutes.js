const router = require('express').Router();
const controller = require('./catalogueControlers');

router.post('/', controller.newCatalogue);
router.get('/', controller.getCatalogue);
router.get('/:id/planning', controller.getPlanning);
router.post('/:id/creneaux', controller.addSlot);
router.get('/:id', controller.getCatalogueById);
router.patch('/:id', controller.updateCatalogue);
router.delete('/:id', controller.deleteCatalogue);

module.exports = router;
