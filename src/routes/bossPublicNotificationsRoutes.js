const router = require('express').Router();
const notifications = require('../controllers/bossPublicNotificationsController');

router.get('/', notifications.dashboard);
router.post('/', notifications.send);

module.exports = router;
