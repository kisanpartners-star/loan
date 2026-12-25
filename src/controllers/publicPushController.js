const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const Subscription = require('../models/PublicPushSubscription');
const webPush = require('../services/webPushService');

const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'notify.windows.com',
  'push.apple.com',
];

const validEndpoint = (value) => {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && PUSH_SERVICE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};

exports.publicKey = asyncHandler(async (req, res) => {
  if (!webPush.isConfigured) throw new ApiError(503, 'Public notifications are temporarily unavailable');
  res.json({ success: true, data: { publicKey: webPush.publicKey } });
});

exports.subscribe = asyncHandler(async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!validEndpoint(endpoint) || !keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string'
    || !keys.p256dh || !keys.auth || keys.p256dh.length > 200 || keys.auth.length > 200) {
    throw new ApiError(422, 'A valid browser push subscription is required');
  }

  const update = {
    endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    userAgent: String(req.get('user-agent') || '').slice(0, 500),
    active: true,
    lastSeenAt: new Date(),
    deactivatedAt: null,
  };
  try {
    await Subscription.updateOne(
      { endpoint },
      { $set: update, $setOnInsert: { subscribedAt: new Date() } },
      { upsert: true, runValidators: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await Subscription.updateOne({ endpoint }, { $set: update }, { runValidators: true });
  }
  res.status(200).json({ success: true, data: { subscribed: true } });
});

exports.unsubscribe = asyncHandler(async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (!validEndpoint(endpoint)) throw new ApiError(422, 'A valid browser push endpoint is required');
  await Subscription.updateOne(
    { endpoint },
    { $set: { active: false, deactivatedAt: new Date() } }
  );
  res.json({ success: true, data: { unsubscribed: true } });
});
