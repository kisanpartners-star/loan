const router = require('express').Router();
const controller = require('../controllers/policyBankController');
const validator = require('../validators/policyBankValidator');
const { validate } = require('../middleware/validate');

router.get('/', controller.list);
router.post('/', validate(validator.create), controller.create);
router.put('/:id', validate(validator.create), controller.update);
router.delete('/:id', controller.remove);

module.exports = router;
