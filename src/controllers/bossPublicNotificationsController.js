const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const Subscription = require('../models/PublicPushSubscription');
const Notification = require('../models/PublicPushNotification');
const webPush = require('../services/webPushService');

const BATCH_SIZE = 50;
const activeDeliveries = new Set();

function safeUrl(value, field, fallback) {
  const url = String(value || fallback).trim();
  if (!url || url.length > 2048 || url.startsWith('//')) {
    throw new ApiError(422, `${field} must be a valid HTTP(S) URL or a site-relative path`);
  }
  if (url.startsWith('/')) return url;
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('invalid URL');
    return parsed.toString();
  } catch {
    throw new ApiError(422, `${field} must be a valid HTTP(S) URL or a site-relative path`);
  }
}

async function deliver(id) {
  const idString = String(id);
  if (activeDeliveries.has(idString)) return;
  activeDeliveries.add(idString);
  try {
    const notification = await Notification.findById(id);
    if (!notification || notification.status !== 'queued') return;
    const targeted = await Subscription.countDocuments({ active: true });
    await Notification.updateOne({ _id: id, status: 'queued' }, {
      $set: { status: 'sending', startedAt: new Date(), 'stats.targeted': targeted },
    });

    const cursor = Subscription.find({ active: true }).select('endpoint keys').lean().cursor();
    let batch = [];
    const sendBatch = async (subscriptions) => {
      const results = await Promise.all(subscriptions.map(async (subscription) => {
        try {
          await webPush.send(subscription, JSON.stringify({
            title: notification.title,
            body: notification.message,
            icon: notification.icon || undefined,
            url: notification.url,
          }));
          return { sent: true };
        } catch (error) {
          return { sent: false, expired: error.statusCode === 404 || error.statusCode === 410, subscription };
        }
      }));
      const sent = results.filter((result) => result.sent).length;
      const failed = results.length - sent;
      const expired = results.filter((result) => result.expired);
      if (expired.length) {
        await Subscription.bulkWrite(expired.map(({ subscription }) => ({
          updateOne: {
            filter: { _id: subscription._id },
            update: { $set: { active: false, deactivatedAt: new Date() } },
          },
        })));
      }
      await Notification.updateOne({ _id: id }, {
        $inc: { 'stats.attempted': results.length, 'stats.sent': sent, 'stats.failed': failed },
      });
    };

    for await (const subscription of cursor) {
      batch.push(subscription);
      if (batch.length >= BATCH_SIZE) {
        await sendBatch(batch);
        batch = [];
      }
    }
    if (batch.length) await sendBatch(batch);
    await Notification.updateOne({ _id: id }, { $set: { status: 'completed', completedAt: new Date() } });
  } catch (error) {
    console.error('Public push delivery failed:', error);
    await Notification.updateOne({ _id: id }, {
      $set: {
        status: 'failed',
        completedAt: new Date(),
        error: String(error.message || 'Delivery failed').slice(0, 500),
      },
    });
  } finally {
    activeDeliveries.delete(idString);
  }
}

exports.dashboard = asyncHandler(async (req, res) => {
  const [totalSubscribed, activeSubscriptions, history] = await Promise.all([
    Subscription.countDocuments({}),
    Subscription.countDocuments({ active: true }),
    Notification.find({}).sort({ createdAt: -1 }).limit(25).lean(),
  ]);
  res.json({
    success: true,
    data: {
      configured: webPush.isConfigured,
      stats: { totalSubscribed, activeSubscriptions },
      history,
    },
  });
});

exports.send = asyncHandler(async (req, res) => {
  if (!webPush.isConfigured) throw new ApiError(503, 'Configure VAPID keys before sending public notifications');
  const title = String(req.body?.title || '').trim();
  const message = String(req.body?.message || '').trim();
  if (!title || title.length > 120) throw new ApiError(422, 'Title is required and must be 120 characters or fewer');
  if (!message || message.length > 1000) throw new ApiError(422, 'Message is required and must be 1000 characters or fewer');
  const icon = req.body?.icon ? safeUrl(req.body.icon, 'Icon', '') : '';
  const url = safeUrl(req.body?.url, 'Redirect URL', '/');
  const notification = await Notification.create({
    title,
    message,
    icon,
    url,
    requestedBy: req.user._id,
    status: 'queued',
    stats: { targeted: 0, attempted: 0, sent: 0, failed: 0 },
  });
  setImmediate(() => deliver(notification._id));
  res.status(202).json({ success: true, data: { notificationId: notification._id } });
});
