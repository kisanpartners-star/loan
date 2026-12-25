const router = require('express').Router();
const push = require('../controllers/publicPushController');

router.get('/vapid-public-key', push.publicKey);
router.post('/subscriptions', push.subscribe);
router.delete('/subscriptions', push.unsubscribe);

module.exports = router;
