const BankCompanyListing = require('../models/BankCompanyListing');
const PolicyBank = require('../models/PolicyBank');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const dateRange = require('../utils/dateRange');
const escapeRegex = require('../utils/escapeRegex');
const matchCompanyName = require('../utils/companyNameMatch');
const { audit } = require('../utils/audit');

const findListing = async (id) => {
  const listing = await BankCompanyListing.findOne({ _id: id, deletedAt: null });
  if (!listing) throw new ApiError(404, 'Company listing not found');
  return listing;
};

exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = paginate(req.query, ['createdAt', 'updatedAt', 'status', 'companyCount'], 'createdAt');
  const query = { deletedAt: null, ...dateRange(req.query) };
  if (['draft', 'published'].includes(req.query.status)) query.status = req.query.status;
  if (req.query.bankId) query.bankId = req.query.bankId;
  if (req.query.search) {
    const regex = new RegExp(escapeRegex(req.query.search), 'i');
    const matchingBanks = await PolicyBank.find({ deletedAt: null, bankName: regex }).distinct('_id');
    query.$or = [{ 'companyEntries.companyName': regex }, { bankId: { $in: matchingBanks } }];
  }
  const [items, total] = await Promise.all([
    BankCompanyListing.find(query).select('-companyEntries').populate('bankId', 'bankName code').sort(sort).skip(skip).limit(limit).lean(),
    BankCompanyListing.countDocuments(query),
  ]);
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) } });
});

exports.stats = asyncHandler(async (_req, res) => {
  const groups = await BankCompanyListing.aggregate([
    { $match: { deletedAt: null } },
    { $group: {
      _id: '$status',
      listings: { $sum: 1 },
      companies: { $sum: '$companyCount' },
      banks: { $addToSet: '$bankId' },
    } },
  ]);
  const stats = groups.reduce((result, group) => {
    result.totalListings += group.listings;
    result.totalCompanies += group.companies;
    result.bankIds.push(...group.banks);
    if (group._id === 'published') result.publishedListings = group.listings;
    if (group._id === 'draft') result.draftListings = group.listings;
    return result;
  }, { totalListings: 0, totalCompanies: 0, publishedListings: 0, draftListings: 0, bankIds: [] });
  res.json({ success: true, data: {
    totalListings: stats.totalListings,
    totalCompanies: stats.totalCompanies,
    publishedListings: stats.publishedListings,
    draftListings: stats.draftListings,
    banks: new Set(stats.bankIds.map(String)).size,
  } });
});

exports.get = asyncHandler(async (req, res) => {
  const listing = await BankCompanyListing.findOne({ _id: req.params.id, deletedAt: null }).populate('bankId', 'bankName code').lean();
  if (!listing) throw new ApiError(404, 'Company listing not found');
  res.json({ success: true, data: listing });
});

const ensureBank = async (bankId) => {
  if (!await PolicyBank.exists({ _id: bankId, deletedAt: null })) throw new ApiError(422, 'Select an available bank');
};

exports.create = asyncHandler(async (req, res) => {
  await ensureBank(req.body.bankId);
  const listing = await BankCompanyListing.create({
    ...req.body,
    companyCount: req.body.companyEntries.length,
    createdBy: req.user._id,
  });
  await audit(req, { action: 'CREATE', entity: 'bank_company_listing', entityId: listing._id, meta: { bankId: listing.bankId, companyCount: listing.companyCount, status: listing.status } });
  res.status(201).json({ success: true, message: 'Company listing created', data: listing });
});

exports.update = asyncHandler(async (req, res) => {
  const listing = await findListing(req.params.id);
  await ensureBank(req.body.bankId);
  Object.assign(listing, req.body, { companyCount: req.body.companyEntries.length });
  await listing.save();
  await audit(req, { action: 'UPDATE', entity: 'bank_company_listing', entityId: listing._id, meta: { bankId: listing.bankId, companyCount: listing.companyCount, status: listing.status } });
  res.json({ success: true, message: 'Company listing updated', data: listing });
});

exports.setStatus = asyncHandler(async (req, res) => {
  const listing = await findListing(req.params.id);
  listing.status = req.body.status;
  await listing.save();
  await audit(req, { action: 'STATUS_CHANGE', entity: 'bank_company_listing', entityId: listing._id, meta: { status: listing.status } });
  res.json({ success: true, message: `Company listing ${listing.status}`, data: listing });
});

exports.remove = asyncHandler(async (req, res) => {
  const listing = await findListing(req.params.id);
  listing.deletedAt = new Date();
  await listing.save();
  await audit(req, { action: 'DELETE', entity: 'bank_company_listing', entityId: listing._id, meta: { companyCount: listing.companyCount } });
  res.json({ success: true, message: 'Company listing deleted' });
});

exports.searchPublic = asyncHandler(async (req, res) => {
  const query = req.query.name.trim();
  const listings = await BankCompanyListing.find({ deletedAt: null, status: 'published' })
    .select('bankId companyEntries')
    .populate('bankId', 'bankName')
    .lean();
  const bestByBank = new Map();
  for (const listing of listings) {
    if (!listing.bankId) continue;
    const match = matchCompanyName(query, listing.companyEntries);
    if (!match) continue;
    const current = bestByBank.get(String(listing.bankId._id));
    if (!current || match.score > current.score) {
      bestByBank.set(String(listing.bankId._id), {
        bankName: listing.bankId.bankName,
        companyName: match.companyName,
        category: match.category,
        score: match.score,
      });
    }
  }
  const results = [...bestByBank.values()].sort((left, right) => right.score - left.score);
  res.json({ success: true, data: { results } });
});
