const mongoose = require('mongoose');

const manager = new mongoose.Schema({
  fullName: { type: String, trim: true, maxlength: 120, default: '' },
  mobileNumber: { type: String, trim: true, maxlength: 20, default: '' },
  email: { type: String, lowercase: true, trim: true, maxlength: 254, default: '' },
  role: { type: String, enum: ['SM', 'ASM', 'RH', 'South Head', 'Area Manager', 'Other'], default: 'SM' },
  customRole: { type: String, trim: true, maxlength: 120, default: '' },
});

const schema = new mongoose.Schema({
  bankId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bank', default: null, index: true },
  policyBankId: { type: mongoose.Schema.Types.ObjectId, ref: 'PolicyBank', default: null, index: true },
  loanTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'LoanType', default: null, index: true },
  location: { type: String, trim: true, maxlength: 120, default: '' },
  managers: { type: [manager], default: [] },
  status: { type: String, enum: ['draft', 'active', 'blocked'], default: 'draft', index: true },
  deletedAt: { type: Date, default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

module.exports = mongoose.model('SMRegistration', schema);
