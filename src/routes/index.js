const router = require('express').Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/auth');
const { allow } = require('../middleware/role');
const loanType = require('../controllers/loanTypeController');
router.get('/health', (req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ success: ready, status: ready ? 'ok' : 'unavailable' });
});
router.use('/auth', require('./authRoutes'));
router.use('/public', require('./publicRoutes'));
router.use('/public-push', require('./publicPushRoutes'));
router.use('/public-loans', require('./publicLoanRoutes'));
router.use('/panel-leads', require('./panelLeadRoutes'));
router.use('/customer-leads', require('./customerLeadRoutes'));
router.use('/visitors', require('./visitorRoutes'));
router.use('/boss', require('./bossRoutes'));
// published loan types for dropdowns
router.get('/loan-types/options', protect, allow('boss', 'admin', 'bank', 'dsa', 'employee', 'connector'), loanType.options);
router.use('/register', require('./registerRoutes'));
router.use('/profile', require('./profileRoutes'));
router.use('/admin', require('./adminRoutes'));
router.use('/bank', require('./bankRoutes'));
router.use('/bank-portal', require('./bankPortalRoutes'));
router.use('/sales-manager', require('./salesManagerRoutes'));
router.use('/employee', require('./employeeRoutes'));
router.use('/dsa', require('./dsaRoutes'));
router.use('/connector', require('./connectorRoutes'));
module.exports = router;
