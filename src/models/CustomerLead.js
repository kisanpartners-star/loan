const mongoose = require('mongoose');

const bankApplicationSchema = new mongoose.Schema({
  bankId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bank', default: null },
  bankName: { type: String, trim: true, maxlength: 120, default: '' },
  salesManagerName: { type: String, trim: true, maxlength: 120, default: '' },
  salesManagerMobile: { type: String, trim: true, maxlength: 20, default: '' },
  salesManagerEmail: { type: String, lowercase: true, trim: true, maxlength: 254, default: '' },
  status: {
    type: String,
    enum: ['document_submitted', 'login_completed', 'documentation_pending', 'verification_initiated', 'approved', 'rejected'],
    default: 'document_submitted',
  },
  remarks: { type: String, trim: true, maxlength: 2000, default: '' },
}, { _id: false });

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  createdRole: { type: String, enum: ['boss', 'admin', 'dsa', 'connector'], required: true },
  name: { type: String, trim: true, maxlength: 120, default: '' },
  mobile: { type: String, trim: true, maxlength: 20, default: '' },
  loanType: { type: String, trim: true, maxlength: 80, default: '' },
  connectorName: { type: String, trim: true, maxlength: 120, default: '' },
  bankApplications: { type: [bankApplicationSchema], default: [] },
  remarks: { type: String, trim: true, maxlength: 4000, default: '' },
  status: { type: String, enum: ['draft', 'active', 'disabled'], default: 'draft', index: true },
  deletedAt: { type: Date, default: null, index: true },
}, { timestamps: true });

schema.index({ companyId:  1, deletedAt: 1, createdAt: -1 });
schema.index({ createdBy: 1, deletedAt: 1, createdAt: -1 });
module.exports = mongoose.model('CustomerLead', schema);
