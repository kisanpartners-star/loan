const router = require('express').Router();
const controller = require('../controllers/bossSMRegistrationController');
const validator = require('../validators/smRegistrationValidator');
const { list } = require('../validators/listValidator');
const { validate } = require('../middleware/validate');

router.get('/options', controller.options);
router.get('/', validate(list, 'query'), controller.list);
router.post('/', validate(validator.save), controller.create);
router.put('/:id', validate(validator.save), controller.update);
router.patch('/:id/status', validate(validator.status), controller.setStatus);
router.delete('/:id', controller.remove);

module.exports = router;
