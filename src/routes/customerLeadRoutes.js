const router = require('express').Router();
const { protect } = require('../middleware/auth');
const { allow } = require('../middleware/role');
const { requireTenant } = require('../middleware/tenant');
const leads = require('../controllers/customerLeadController');

router.use(protect, allow('boss', 'admin', 'dsa', 'connector'), (req, res, next) => (
  req.user.role === 'boss' ? next() : requireTenant(req, res, next)
));
router.get('/options', leads.options);
router.get('/', leads.list);
router.post('/', leads.create);
router.put('/:id', leads.update);
router.patch('/:id/status', leads.setStatus);
router.delete('/:id', leads.remove);
module.exports = router;
