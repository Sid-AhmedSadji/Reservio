const router = require('express').Router();
const controller = require('./rechercheControlers');

router.post('/', controller.newRecherche);
router.get('/', controller.getRecherche);
router.get('/:id', controller.getRechercheById);
router.patch('/:id', controller.updateRecherche);
router.delete('/:id', controller.deleteRecherche);

module.exports = router;
