const router = require('express').Router();
const controller = require('../controllers/companyListingController');
const validator = require('../validators/companyListingValidator');
const { list } = require('../validators/listValidator');
const { Joi } = require('../validators/common');
const { validate } = require('../middleware/validate');

router.get('/stats', controller.stats);
router.get('/', validate(list.keys({
  bankId: Joi.string().hex().length(24).allow(''),
}), 'query'), controller.list);
router.post('/', validate(validator.upsert), controller.create);
router.get('/:id', controller.get);
router.put('/:id', validate(validator.upsert), controller.update);
router.patch('/:id/status', validate(validator.status), controller.setStatus);
router.delete('/:id', controller.remove);

module.exports = router;
