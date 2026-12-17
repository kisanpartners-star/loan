const LoanType = require('../models/LoanType');
const PolicyBank = require('../models/PolicyBank');
const SMRegistration = require('../models/SMRegistration');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const { audit } = require('../utils/audit');

const findRegistration = async (id) => {
  const registration = await SMRegistration.findOne({ _id: id, deletedAt: null });
  if (!registration) throw new ApiError(404, 'SM registration not found');
  return registration;
};

async function validateReferences(values) {
  if (values.policyBankId) {
    const bank = await PolicyBank.exists({ _id: values.policyBankId, deletedAt: null });
    if (!bank) throw new ApiError(422, 'Select a bank from Policies');
  }
  if (values.loanTypeId) {
    const loanType = await LoanType.exists({ _id: values.loanTypeId, status: 'published', deletedAt: null });
    if (!loanType) throw new ApiError(422, 'Select a published loan type');
  }
}

exports.options = asyncHandler(async (req, res) => {
  const [banks, loanTypes] = await Promise.all([
    PolicyBank.find({ deletedAt: null }).select('bankName code').sort({ bankName: 1 }).lean(),
    LoanType.find({ status: 'published', deletedAt: null }).select('name').sort({ name: 1 }).lean(),
  ]);
  res.json({ success: true, data: { banks, loanTypes } });
});

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = paginate(req.query, ['createdAt', 'status', 'updatedAt'], 'updatedAt');
  const query = { deletedAt: null };
  if (req.query.status && req.query.status !== 'all') query.status = req.query.status;
  if (req.query.role) query['managers.role'] = req.query.role;
  if (req.query.search) {
    const regex = new RegExp(escapeRegex(req.query.search), 'i');
    query.$or = [
      { 'managers.fullName': regex },
      { 'managers.role': regex },
      { 'managers.customRole': regex },
      { 'managers.email': regex },
      { 'managers.mobileNumber': regex },
    ];
  }
  const [items, total] = await Promise.all([
    SMRegistration.find(query).populate('bankId', 'bankName').populate('policyBankId', 'bankName code').populate('loanTypeId', 'name').sort(sort).skip(skip).limit(limit).lean(),
    SMRegistration.countDocuments(query),
  ]);
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) } });
});

async function save(req, registration) {
  const { saveAsDraft, ...values } = req.body;
  await validateReferences(values);
  const status = saveAsDraft ? 'draft' : registration.status === 'blocked' ? 'blocked' : 'active';
  Object.assign(registration, values, { status });
  await registration.save();
}

exports.create = asyncHandler(async (req, res) => {
  const registration = new SMRegistration({ createdBy: req.user._id });
  await save(req, registration);
  await audit(req, { action: 'CREATE', entity: 'smRegistration', entityId: registration._id, meta: { managerCount: registration.managers.length, draft: registration.status === 'draft' } });
  res.status(201).json({ success: true, message: registration.status === 'draft' ? 'SM registration draft saved' : 'SM registration created', data: registration });
});

exports.update = asyncHandler(async (req, res) => {
  const registration = await findRegistration(req.params.id);
  await save(req, registration);
  await audit(req, { action: 'UPDATE', entity: 'smRegistration', entityId: registration._id, meta: { managerCount: registration.managers.length, draft: registration.status === 'draft' } });
  res.json({ success: true, message: registration.status === 'draft' ? 'SM registration draft saved' : 'SM registration updated', data: registration });
});

exports.setStatus = asyncHandler(async (req, res) => {
  const registration = await findRegistration(req.params.id);
  registration.status = req.body.action === 'draft' ? 'draft' : req.body.action === 'block' ? 'blocked' : 'active';
  await registration.save();
  await audit(req, { action: 'STATUS_CHANGE', entity: 'smRegistration', entityId: registration._id, meta: { status: registration.status } });
  res.json({ success: true, message: `SM registration ${registration.status}`, data: registration });
});

exports.remove = asyncHandler(async (req, res) => {
  const registration = await findRegistration(req.params.id);
  registration.deletedAt = new Date();
  await registration.save();
  await audit(req, { action: 'DELETE', entity: 'smRegistration', entityId: registration._id, meta: { managerCount: registration.managers.length } });
  res.json({ success: true, message: 'SM registration deleted' });
});
