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
  submittedAt: Date,
  deletedAt: { type: Date, default: null, index: true },
}, { timestamps: true });

schema.index({ userId: 1, deletedAt: 1, createdAt: -1 });
module.exports = mongoose.model('PanelLead', schema);
