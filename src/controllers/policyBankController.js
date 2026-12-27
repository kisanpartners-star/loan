const PolicyBank = require('../models/PolicyBank');
const PolicyBankCounter = require('../models/PolicyBankCounter');
const Policy = require('../models/Policy');
const BankCompanyListing = require('../models/BankCompanyListing');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { audit } = require('../utils/audit');

const find = async (id) => {
  const bank = await PolicyBank.findOne({ _id: id, deletedAt: null });
  if (!bank) throw new ApiError(404, 'Bank not found');
  return bank;
};

const nextSerial = async () => {
  try {
    const counter = await PolicyBankCounter.findOneAndUpdate(
      { key: 'policy-bank' },
      { $inc: { sequence: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    return counter.sequence;
  } catch (error) {
    if (error.code !== 11000) throw error;
    const counter = await PolicyBankCounter.findOneAndUpdate(
      { key: 'policy-bank' },
      { $inc: { sequence: 1 } },
      { new: true },
    );
    if (!counter) throw error;
    return counter.sequence;
  }
};

exports.list = asyncHandler(async (_req, res) => {
  const items = await PolicyBank.find({ deletedAt: null }).select('bankName code').sort({ bankName: 1 }).lean();
  res.json({ success: true, data: items });
});

exports.create = asyncHandler(async (req, res) => {
  const serialNumber = await nextSerial();
  const bank = await PolicyBank.create({
    bankName: req.body.bankName,
    serialNumber,
    code: `waytoloan26${String(serialNumber).padStart(3, '0')}`,
  });
  await audit(req, { action: 'CREATE', entity: 'policy_bank', entityId: bank._id, meta: { bankName: bank.bankName, code: bank.code } });
  res.status(201).json({ success: true, message: 'Bank created', data: bank });
});

exports.update = asyncHandler(async (req, res) => {
  const bank = await find(req.params.id);
  bank.bankName = req.body.bankName;
  await bank.save();
  await audit(req, { action: 'UPDATE', entity: 'policy_bank', entityId: bank._id, meta: { bankName: bank.bankName, code: bank.code } });
  res.json({ success: true, message: 'Bank updated', data: bank });
});

exports.remove = asyncHandler(async (req, res) => {
  const bank = await find(req.params.id);
  const [policyCount, listingCount] = await Promise.all([
    Policy.countDocuments({ bankId: bank._id, deletedAt: null }),
    BankCompanyListing.countDocuments({ bankId: bank._id, deletedAt: null }),
  ]);
  if (policyCount || listingCount) throw new ApiError(409, 'This bank is assigned to policies or company listings. Change those records to another bank before deleting it.');
  bank.deletedAt = new Date();
  await bank.save();
  await audit(req, { action: 'DELETE', entity: 'policy_bank', entityId: bank._id, meta: { bankName: bank.bankName, code: bank.code } });
  res.json({ success: true, message: 'Bank deleted' });
});
