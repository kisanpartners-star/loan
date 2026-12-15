const mongoose = require('mongoose');
const CustomerLead = require('../models/CustomerLead');
const Bank = require('../models/Bank');
const Connector = require('../models/Connector');
const LoanType = require('../models/LoanType');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const { sanitizeValue } = require('../utils/loanForm');
const { audit } = require('../utils/audit');

const APPLICATION_STATUSES = [
  'document_submitted',
  'login_completed',
  'documentation_pending',
  'verification_initiated',
  'approved',
  'rejected',
];
const LEAD_STATUSES = ['draft', 'active', 'disabled'];
const isBoss = (req) => req.user.role === 'boss';
const visibleLeadQuery = (req) => {
  const query = { deletedAt: null };
  if (!isBoss(req)) {
    query.companyId = req.user.companyId;
    if (req.user.role !== 'admin') query.createdBy = req.user._id;
  }
  return query;
};
const findLead = async (req) => {
  const lead = await CustomerLead.findOne({ _id: req.params.id, ...visibleLeadQuery(req) });
  if (!lead) throw new ApiError(404, 'Customer lead not found');
  return lead;
};
const normalize = (body) => {
  const data = sanitizeValue(body || {});
  const text = (value) => typeof value === 'string' ? value.trim() : '';
  return {
    name: text(data.name),
    mobile: text(data.mobile),
    loanType: text(data.loanType),
    connectorName: text(data.connectorName),
    remarks: text(data.remarks),
    bankApplications: Array.isArray(data.bankApplications) ? data.bankApplications.map((item) => {
      const application = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
      return {
        bankId: text(application.bankId) || null,
        bankName: text(application.bankName),
        salesManagerName: text(application.salesManagerName),
        salesManagerMobile: text(application.salesManagerMobile),
        salesManagerEmail: text(application.salesManagerEmail).toLowerCase(),
        status: text(application.status) || 'document_submitted',
        remarks: text(application.remarks),
      };
    }) : [],
  };
};
const validateLead = async (req, data, status) => {
  if (!LEAD_STATUSES.includes(status)) throw new ApiError(422, 'Invalid lead status');
  if (data.bankApplications.length > 50) throw new ApiError(422, 'A lead cannot have more than 50 bank applications');
  for (const application of data.bankApplications) {
    if (!APPLICATION_STATUSES.includes(application.status)) throw new ApiError(422, 'Invalid bank application status');
    if (application.bankId && !mongoose.isValidObjectId(application.bankId)) throw new ApiError(422, 'Select a valid bank');
  }
  if (status === 'draft') return;

  if (!data.name || !data.loanType) throw new ApiError(422, 'Customer name and loan type are required');
  if (!/^[6-9]\d{9}$/.test(data.mobile)) throw new ApiError(422, 'Customer mobile number must be 10 digits starting with 6-9');
  if (!data.bankApplications.length) throw new ApiError(422, 'Add at least one bank application');
  for (const application of data.bankApplications) {
    if (!application.bankName) throw new ApiError(422, 'Select or enter a bank for every application');
    if (!application.salesManagerName) throw new ApiError(422, 'Sales Manager name is required for every bank application');
    if (!/^[6-9]\d{9}$/.test(application.salesManagerMobile)) throw new ApiError(422, 'Sales Manager mobile number must be 10 digits starting with 6-9');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(application.salesManagerEmail)) throw new ApiError(422, 'Enter a valid Sales Manager email address');
  }

  const bankIds = [...new Set(data.bankApplications.map((item) => item.bankId).filter(Boolean))];
  const bankQuery = { _id: { $in: bankIds }, deletedAt: null, status: 'active' };
  if (!isBoss(req)) bankQuery.companyId = req.user.companyId;
  const banks = bankIds.length ? await Bank.find(bankQuery).select('_id bankName').lean() : [];
  if (banks.length !== bankIds.length) throw new ApiError(422, 'One or more selected banks are unavailable');
  const bankNames = new Map(banks.map((bank) => [String(bank._id), bank.bankName]));
  data.bankApplications = data.bankApplications.map((application) => ({
    ...application,
    bankName: bankNames.get(application.bankId) || application.bankName,
  }));
  const loanType = await LoanType.findOne({ name: data.loanType, status: 'published', deletedAt: null }).select('_id').lean();
  if (!loanType) throw new ApiError(422, 'Select a published loan type');
};

exports.options = asyncHandler(async (req, res) => {
  const bankQuery = { deletedAt: null, status: 'active' };
  const connectorQuery = { deletedAt: null, status: 'active' };
  if (!isBoss(req)) {
    bankQuery.companyId = req.user.companyId;
    connectorQuery.companyId = req.user.companyId;
  }
  const [banks, connectors, loanTypes] = await Promise.all([
    Bank.find(bankQuery).select('_id bankName branchName').sort({ bankName: 1 }).lean(),
    Connector.find(connectorQuery).select('fullName').sort({ fullName: 1 }).lean(),
    LoanType.find({ deletedAt: null, status: 'published' }).select('name').sort({ name: 1 }).lean(),
  ]);
  res.json({ success: true, data: { banks, connectors, loanTypes } });
});

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = paginate(req.query, ['createdAt', 'name', 'mobile', 'loanType', 'status'], 'createdAt');
  const query = visibleLeadQuery(req);
  if (LEAD_STATUSES.includes(req.query.status)) query.status = req.query.status;
  else if (APPLICATION_STATUSES.includes(req.query.status)) query['bankApplications.status'] = req.query.status;
  if (req.query.search) {
    const search = new RegExp(escapeRegex(req.query.search), 'i');
    query.$or = [
      { name: search },
      { mobile: search },
      { loanType: search },
      { connectorName: search },
      { remarks: search },
      { 'bankApplications.bankName': search },
      { 'bankApplications.salesManagerName': search },
      { 'bankApplications.salesManagerMobile': search },
      { 'bankApplications.salesManagerEmail': search },
      { 'bankApplications.remarks': search },
    ];
  }
  const [items, total] = await Promise.all([
    CustomerLead.find(query).sort(sort).skip(skip).limit(limit).lean(),
    CustomerLead.countDocuments(query),
  ]);
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) || 1 } });
});

exports.create = asyncHandler(async (req, res) => {
  const data = normalize(req.body);
  const status = req.body.status === 'active' ? 'active' : 'draft';
  await validateLead(req, data, status);
  const lead = await CustomerLead.create({
    ...data,
    companyId: isBoss(req) ? null : req.user.companyId,
    createdBy: req.user._id,
    createdRole: req.user.role,
    status,
  });
  await audit(req, { action: 'CREATE', entity: 'customerLead', entityId: lead._id, meta: { name: lead.name, status } });
  res.status(201).json({ success: true, data: lead });
});

exports.update = asyncHandler(async (req, res) => {
  const lead = await findLead(req);
  const data = normalize(req.body);
  const status = req.body.status || lead.status;
  await validateLead(req, data, status);
  Object.assign(lead, data, { status });
  await lead.save();
  await audit(req, { action: 'UPDATE', entity: 'customerLead', entityId: lead._id, meta: { name: lead.name, status } });
  res.json({ success: true, data: lead });
});

exports.setStatus = asyncHandler(async (req, res) => {
  if (!LEAD_STATUSES.includes(req.body.status)) throw new ApiError(422, 'Invalid lead status');
  const lead = await findLead(req);
  if (req.body.status === 'active') {
    const data = {
      name: lead.name,
      mobile: lead.mobile,
      loanType: lead.loanType,
      bankApplications: lead.bankApplications.map((application) => ({
        bankId: String(application.bankId || ''),
        bankName: application.bankName,
        salesManagerName: application.salesManagerName,
        salesManagerMobile: application.salesManagerMobile,
        salesManagerEmail: application.salesManagerEmail,
        status: application.status,
        remarks: application.remarks,
      })),
    };
    await validateLead(req, data, 'active');
    lead.bankApplications = data.bankApplications;
  }
  lead.status = req.body.status;
  await lead.save();
  await audit(req, { action: 'STATUS_CHANGE', entity: 'customerLead', entityId: lead._id, meta: { status: lead.status } });
  res.json({ success: true, data: lead });
});

exports.remove = asyncHandler(async (req, res) => {
  const lead = await findLead(req);
  lead.deletedAt = new Date();
  await lead.save();
  await audit(req, { action: 'DELETE', entity: 'customerLead', entityId: lead._id, meta: { name: lead.name } });
  res.json({ success: true, message: 'Customer lead deleted' });
});
