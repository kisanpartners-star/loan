const mongoose = require('mongoose');

const documentSchema = new mongoose.Schema({
  key: { type: String, required: true },
  label: { type: String, required: true },
  originalName: { type: String, required: true },
  storageName: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, default: 0 },
  url: { type: String, required: true },
  uploadedAt: { type: Date, default: Date.now },
});

const bankApplicationSchema = new mongoose.Schema({
  bankId: { type: mongoose.Schema.Types.ObjectId, ref: 'Bank', default: null },
  bankRegistrationId: { type: mongoose.Schema.Types.ObjectId, ref: 'BankRegistration', default: null },
  policyBankId: { type: mongoose.Schema.Types.ObjectId, ref: 'PolicyBank', default: null },
  bankName: { type: String, required: true, trim: true, maxlength: 120 },
  smRegistrationId: { type: mongoose.Schema.Types.ObjectId, ref: 'SMRegistration', required: true },
  smName: { type: String, trim: true, maxlength: 120, default: '' },
  managers: [{
    _id: false,
    managerId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fullName: { type: String, trim: true, maxlength: 120 },
    role: { type: String, trim: true, maxlength: 120 },
  }],
  employees: [{
    _id: false,
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, trim: true, maxlength: 120 },
    designation: { type: String, trim: true, maxlength: 120, default: '' },
    staffType: { type: String, enum: ['employee'], default: 'employee' },
  }],
  reviewerUserIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  eligibility: { type: mongoose.Schema.Types.Mixed, default: {} },
  reviewStatus: { type: String, enum: ['pending_review', 'eligible', 'rejected'], default: 'pending_review' },
  applicationStatus: { type: String, enum: ['not_applied', 'applied', 'in_review', 'documentation_pending', 'approved', 'rejected', 'disbursed'], default: 'not_applied' },
  disposition: { type: String, trim: true, maxlength: 2000, default: '' },
  appliedAt: Date,
  history: [{
    _id: false,
    status: { type: String, required: true },
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    actorName: { type: String, trim: true, maxlength: 120, default: '' },
    actorRole: { type: String, trim: true, maxlength: 40, default: '' },
    createdAt: { type: Date, default: Date.now },
  }],
  messages: [{
    _id: false,
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String, trim: true, maxlength: 120, default: '' },
    senderRole: { type: String, trim: true, maxlength: 40, default: '' },
    text: { type: String, required: true, trim: true, maxlength: 4000 },
    createdAt: { type: Date, default: Date.now },
  }],
});

const schema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['admin', 'dsa', 'employee'], required: true },
  leadNo: { type: String, unique: true, sparse: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  mobile: { type: String, required: true, trim: true, maxlength: 20 },
  loanType: { type: String, required: true, trim: true },
  flow: { type: String, enum: ['A', 'B', 'C'], required: true },
  status: { type: String, enum: ['draft', 'submitted'], default: 'draft', index: true },
  currentStep: { type: Number, default: 0 },
  formData: { type: mongoose.Schema.Types.Mixed, default: {} },
  documents: { type: [documentSchema], default: [] },
  bankApplications: { type: [bankApplicationSchema], default: [] },
  submittedAt: Date,
  deletedAt: { type: Date, default: null, index: true },
}, { timestamps: true });

schema.index({ userId: 1, deletedAt: 1, createdAt: -1 });
module.exports = mongoose.model('PanelLead', schema);
