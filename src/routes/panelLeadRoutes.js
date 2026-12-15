const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { allow } = require('../middleware/role');
const { requireTenant } = require('../middleware/tenant');
const leads = require('../controllers/panelLeadController');
const { list } = require('../validators/listValidator');
const { validate } = require('../middleware/validate');

router.use(protect, allow('admin', 'dsa', 'employee'), requireTenant);
router.get('/', validate(list, 'query'), leads.list);
router.post('/', leads.create);
router.get('/:id', leads.get);
router.patch('/:id/step', leads.saveStep);
router.post('/:id/documents', leads.load, leads.uploadDocument);
router.get('/:id/documents/:documentId', leads.downloadDocument);
router.post('/:id/submit', leads.submit);
module.exports = router;
