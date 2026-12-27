const fs = require('fs');
const router = require('express').Router();
const controller = require('../controllers/companyListingController');
const validator = require('../validators/companyListingValidator');
const { list } = require('../validators/listValidator');
const { Joi } = require('../validators/common');
const { validate } = require('../middleware/validate');
const companyListingUpload = require('../middleware/companyListingUpload');
const validateImport = validate(validator.import);
const validateUploadedImport = (req, res, next) => validateImport(req, res, (error) => {
  if (!error || !req.file) return next(error);
  fs.promises.unlink(req.file.path)
    .catch((cleanupError) => console.error('Invalid company listing upload cleanup failed:', cleanupError.message))
    .finally(() => next(error));
});

router.get('/stats', controller.stats);
router.post('/import', companyListingUpload.single('file'), validateUploadedImport, controller.importExcel);
router.get('/', validate(list.keys({
  bankId: Joi.string().hex().length(24).allow(''),
}), 'query'), controller.list);
router.get('/:id', controller.get);
router.patch('/:id/status', validate(validator.status), controller.setStatus);
router.delete('/:id', controller.remove);

module.exports = router;
