const router = require('express').Router();
const workflow = require('../controllers/panelLeadWorkflowController');
const validator = require('../validators/panelLeadWorkflowValidator');
const { validate } = require('../middleware/validate');
const { list } = require('../validators/listValidator');

router.get('/', validate(list, 'query'), workflow.bossList);
router.get('/:id', workflow.bossGet);
router.get('/:id/documents/:documentId', workflow.bossDownloadDocument);
router.patch('/:id/bank-applications/:applicationId/status', validate(validator.status), workflow.updateStatus);
router.post('/:id/bank-applications/:applicationId/messages', validate(validator.message), workflow.sendMessage);

module.exports = router;
