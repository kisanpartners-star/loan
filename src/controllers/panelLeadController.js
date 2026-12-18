const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const PanelLead = require('../models/PanelLead');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const dateRange = require('../utils/dateRange');
const escapeRegex = require('../utils/escapeRegex');
const { getFlowForLoanType, flows } = require('../loanFormConfig');
const { sanitizeValue, validateAgainstConfig } = require('../utils/loanForm');
const workflow = require('../services/panelLeadWorkflow');

const ownerFilter = (req) => ({
  _id: req.params.id,
  companyId: req.user.companyId,
  userId: req.user._id,
  role: req.user.role,
  deletedAt: null,
});

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = paginate(req.query, ['createdAt', 'name', 'loanType', 'leadNo', 'status'], 'createdAt');
  const query = { companyId: req.user.companyId, userId: req.user._id, role: req.user.role, deletedAt: null, ...dateRange(req.query) };
  if (req.query.status && ['draft', 'submitted'].includes(req.query.status)) query.status = req.query.status;
  if (req.query.search) {
    const search = new RegExp(escapeRegex(req.query.search), 'i');
    query.$or = [{ name: search }, { mobile: search }, { loanType: search }, { leadNo: search }];
  }
  const [items, total] = await Promise.all([
    PanelLead.find(query).sort(sort).skip(skip).limit(limit).select('leadNo name mobile loanType status currentStep createdAt submittedAt bankApplications').lean(),
    PanelLead.countDocuments(query),
  ]);
  items.forEach((lead) => {
    lead.bankApplications = (lead.bankApplications || []).map((application) => workflow.publicApplication(application));
  });
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) || 1 } });
});

exports.get = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne(ownerFilter(req));
  if (!lead) throw new ApiError(404, 'Lead not found');
  const data = lead.toObject();
  data.bankApplications = data.bankApplications.map((application) => workflow.publicApplication(application));
  data.documents = data.documents.map(({ storageName, ...document }) => document);
  res.json({ success: true, data });
});

exports.assignmentOptions = asyncHandler(async (req, res) => {
  if (req.user.role !== 'dsa') throw new ApiError(403, 'Only DSA accounts can select bank teams for these leads');
  const loanType = String(req.query.loanType || '').trim();
  if (!loanType) throw new ApiError(422, 'Loan type is required');
  res.json({ success: true, data: { banks: await workflow.assignmentOptions(loanType) } });
});

exports.create = asyncHandler(async (req, res) => {
  const payload = sanitizeValue(req.body || {});
  const name = String(payload.name || '').trim();
  const mobile = String(payload.mobile || '').trim();
  const loanType = String(payload.loanType || '').trim();
  if (!name || !loanType) throw new ApiError(400, 'Name and loan type are required');
  if (!/^[6-9]\d{9}$/.test(mobile)) throw new ApiError(400, 'Mobile number must be 10 digits starting with 6-9');
  const flow = getFlowForLoanType(loanType);
  const lead = await PanelLead.create({
    companyId: req.user.companyId,
    userId: req.user._id,
    role: req.user.role,
    name,
    mobile,
    loanType,
    flow,
    formData: { name, mobile, loanType },
  });
  res.status(201).json({ success: true, data: { applicationId: String(lead._id) } });
});

exports.saveStep = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne(ownerFilter(req));
  if (!lead) throw new ApiError(404, 'Lead not found');
  if (lead.status !== 'draft') throw new ApiError(409, 'Submitted leads cannot be edited');
  const data = sanitizeValue(req.body || {});
  const { currentStep, ...fields } = data;
  lead.formData = { ...lead.formData, ...fields };
  if (typeof currentStep === 'number' && Number.isInteger(currentStep) && currentStep >= 0) lead.currentStep = currentStep;
  if (lead.formData.name) lead.name = String(lead.formData.name);
  if (lead.formData.mobile) lead.mobile = String(lead.formData.mobile);
  await lead.save();
  res.json({ success: true, data: { applicationId: lead._id, currentStep: lead.currentStep, formData: lead.formData } });
});

exports.load = asyncHandler(async (req, res, next) => {
  const lead = await PanelLead.findOne(ownerFilter(req));
  if (!lead) throw new ApiError(404, 'Lead not found');
  req.panelLead = lead;
  next();
});

const uploadDir = (id) => path.join(__dirname, '..', '..', 'private-uploads', 'panel-leads', String(id));
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const target = uploadDir(req.panelLead._id);
    fs.mkdirSync(target, { recursive: true });
    cb(null, target);
  },
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${path.extname(file.originalname || '').toLowerCase()}`),
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const valid = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'].includes(file.mimetype);
    if (valid) return cb(null, true);
    cb(new ApiError(422, 'Unsupported file type. Allowed: PDF, JPG, JPEG, PNG, WEBP, MP4, MOV, WEBM'));
  },
}).single('file');

exports.uploadDocument = [
  (req, res, next) => upload(req, res, (error) => {
    if (error) return next(error);
    next();
  }),
  asyncHandler(async (req, res) => {
    const lead = req.panelLead;
    if (lead.status !== 'draft') throw new ApiError(409, 'Submitted leads cannot be edited');
    if (!req.file) throw new ApiError(400, 'File is required');
    const docKey = String(req.body.docKey || req.body.key || '').trim();
    const allFields = (flows[lead.flow]?.steps || []).flatMap((step) => (step.sections || []).flatMap((section) => section.fields || []));
    const field = allFields.find((item) => item.type === 'file' && (item.fileKey || item.name) === docKey);
    if (!field) {
      fs.unlinkSync(req.file.path);
      throw new ApiError(422, 'Document field is not part of this loan form');
    }
    lead.documents.push({
      key: docKey,
      label: field.label,
      originalName: req.file.originalname,
      storageName: req.file.filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
      url: '',
      uploadedAt: new Date(),
    });
    const document = lead.documents[lead.documents.length - 1];
    document.url = `/api/panel-leads/${lead._id}/documents/${document._id}`;
    await lead.save();
    res.status(201).json({ success: true, data: document });
  }),
];

exports.downloadDocument = asyncHandler(async (req, res) => {
  let lead = await PanelLead.findOne(ownerFilter(req));
  if (!lead && ['bank', 'salesManager', 'employee'].includes(req.user.role)) {
    lead = await PanelLead.findOne({
      _id: req.params.id,
      status: 'submitted',
      deletedAt: null,
      'bankApplications.reviewerUserIds': req.user._id,
    });
    const canAccessDocuments = lead?.bankApplications.some((application) => (
      application.appliedAt && workflow.canReview(req, application)
    ));
    if (!canAccessDocuments) throw new ApiError(404, 'Document not found');
  }
  if (!lead) throw new ApiError(404, 'Lead not found');
  const document = lead.documents.id(req.params.documentId);
  if (!document) throw new ApiError(404, 'Document not found');
  const filePath = path.join(uploadDir(lead._id), path.basename(document.storageName));
  if (!fs.existsSync(filePath)) throw new ApiError(404, 'Document file not found');
  res.download(filePath, document.originalName);
});

exports.submit = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne(ownerFilter(req));
  if (!lead) throw new ApiError(404, 'Lead not found');
  if (lead.status !== 'draft') throw new ApiError(409, 'Lead has already been submitted');
  if (!String(lead.formData?.name || '').trim()) throw new ApiError(400, 'Name is required');
  if (!/^[6-9]\d{9}$/.test(String(lead.formData?.mobile || ''))) throw new ApiError(400, 'Mobile number must be 10 digits starting with 6-9');
  if (lead.formData?.loanType !== lead.loanType) throw new ApiError(400, 'Loan type cannot be changed after starting a lead');
  const errors = validateAgainstConfig(lead.flow, lead.formData || {}, lead.documents);
  if (errors.length) return res.status(400).json({ success: false, message: errors[0].message, details: errors });
  if (req.user.role === 'dsa') {
    const amount = Number(lead.formData.requestedLoanAmount);
    const tenure = Number(lead.formData.requestedTenureMonths);
    if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(422, 'Requested loan amount is required');
    if (!Number.isFinite(tenure) || tenure <= 0) throw new ApiError(422, 'Requested loan tenure is required');
    lead.bankApplications = await workflow.buildApplications(lead, req.body.bankAssignments);
  }
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let sequence = 1;
  let leadNo = `PL-${stamp}-${String(sequence).padStart(4, '0')}`;
  while (await PanelLead.exists({ leadNo })) {
    sequence += 1;
    leadNo = `PL-${stamp}-${String(sequence).padStart(4, '0')}`;
  }
  lead.leadNo = leadNo;
  lead.status = 'submitted';
  lead.submittedAt = new Date();
  await lead.save();
  res.json({
    success: true,
    data: {
      applicationNo: lead.leadNo,
      status: lead.status,
      bankApplications: lead.bankApplications.map((application) => workflow.publicApplication(application)),
    },
  });
});
