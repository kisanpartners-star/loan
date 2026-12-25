const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  icon: { type: String, default: '', maxlength: 2048 },
  url: { type: String, required: true, maxlength: 2048 },
  status: { type: String, enum: ['queued', 'sending', 'completed', 'failed'], default: 'queued', index: true },
  stats: {
    targeted: { type: Number, default: 0 },
    attempted: { type: Number, default: 0 },
    sent: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
  },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
  error: { type: String, default: '', maxlength: 500 },
}, { timestamps: true });

module.exports = mongoose.model('PublicPushNotification', schema);
