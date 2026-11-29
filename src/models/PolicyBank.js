const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  bankName: { type: String, required: true, trim: true, maxlength: 120 },
  code: { type: String, required: true, unique: true, trim: true },
  serialNumber: { type: Number, required: true, unique: true },
  deletedAt: { type: Date, default: null, index: true },
}, { timestamps: true });

module.exports = mongoose.model('PolicyBank', schema);
