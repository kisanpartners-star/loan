const mongoose = require('mongoose');

const companyEntrySchema = new mongoose.Schema({
  companyName: { type: String, required: true, trim: true, maxlength: 200 },
  category: { type: String, required: true, trim: true, maxlength: 120 },
}, { _id: false });

const schema = new mongoose.Schema({
  bankId: { type: mongoose.Schema.Types.ObjectId, ref: 'PolicyBank', required: true, index: true },
  companyEntries: { type: [companyEntrySchema], default: [] },
  companyCount: { type: Number, required: true, default: 0 },
  status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
  activeImportId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  importing: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('BankCompanyListing', schema);
