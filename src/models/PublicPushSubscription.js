const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  endpoint: { type: String, required: true, unique: true, maxlength: 2048 },
  keys: {
    p256dh: { type: String, required: true, maxlength: 200 },
    auth: { type: String, required: true, maxlength: 200 },
  },
  userAgent: { type: String, default: '', maxlength: 500 },
  active: { type: Boolean, default: true, index: true },
  subscribedAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  deactivatedAt: { type: Date, default: null },
}, { timestamps: true });

module.exports = mongoose.model('PublicPushSubscription', schema);
