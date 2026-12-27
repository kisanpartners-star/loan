const fs = require('fs');
const mongoose = require('mongoose');
const BankCompanyListing = require('../models/BankCompanyListing');
const BankCompanyListingEntry = require('../models/BankCompanyListingEntry');
const PolicyBank = require('../models/PolicyBank');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const dateRange = require('../utils/dateRange');
const escapeRegex = require('../utils/escapeRegex');
const { normalize, isExactCompanyNameMatch } = require('../utils/companyNameMatch');
const { importCompanyWorkbook } = require('../services/companyListingExcelImport');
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
    const normalizedSearch = normalize(req.query.search);
    const scopedListings = normalizedSearch
      ? await BankCompanyListing.find(query).select('_id activeImportId').lean()
      : [];
    const activeImportIds = scopedListings.map((item) => item.activeImportId).filter(Boolean);
    const matchingListingIds = activeImportIds.length
      ? await BankCompanyListingEntry.distinct('listingId', {
        importId: { $in: activeImportIds },
        normalizedName: new RegExp(`^${escapeRegex(normalizedSearch)}`),
      })
      : [];
    query.$or = [
      { 'companyEntries.companyName': regex },
      { bankId: { $in: matchingBanks } },
      { _id: { $in: matchingListingIds } },
    ];
  }
  const [items, total] = await Promise.all([
    BankCompanyListing.find({ ...query, importing: { $ne: true } }).select('-companyEntries').populate('bankId', 'bankName code').sort(sort).skip(skip).limit(limit).lean(),
    BankCompanyListing.countDocuments({ ...query, importing: { $ne: true } }),
  ]);
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) } });
});

exports.stats = asyncHandler(async (_req, res) => {
  const groups = await BankCompanyListing.aggregate([
    { $match: { deletedAt: null, $or: [{ importing: { $ne: true } }, { activeImportId: { $ne: null } }] } },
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
  const listing = await BankCompanyListing.findOne({ _id: req.params.id, deletedAt: null }).select('-companyEntries').populate('bankId', 'bankName code').lean();
  if (!listing) throw new ApiError(404, 'Company listing not found');
  res.json({ success: true, data: listing });
});

const ensureBank = async (bankId) => {
  if (!await PolicyBank.exists({ _id: bankId, deletedAt: null })) throw new ApiError(422, 'Select an available bank');
};

const removeTempFile = async (filePath) => {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Company listing upload cleanup failed:', error.message);
  }
};

exports.importExcel = asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) throw new ApiError(422, 'Select an .xlsx workbook to upload');

  let listing;
  let created = false;
  let importId;
  let previousImportId = null;
  let committed = false;
  try {
    await ensureBank(req.body.bankId);
    if (req.body.listingId) {
      listing = await BankCompanyListing.findOneAndUpdate(
        { _id: req.body.listingId, deletedAt: null, importing: { $ne: true } },
        { $set: { importing: true } },
        { new: true },
      );
      if (!listing) {
        if (!await BankCompanyListing.exists({ _id: req.body.listingId, deletedAt: null })) throw new ApiError(404, 'Company listing not found');
        throw new ApiError(409, 'This company listing is already being imported.');
      }
      previousImportId = listing.activeImportId || null;
    } else {
      listing = await BankCompanyListing.create({
        bankId: req.body.bankId,
        companyEntries: [],
        companyCount: 0,
        status: 'draft',
        importing: true,
        createdBy: req.user._id,
      });
      created = true;
    }

    importId = new mongoose.Types.ObjectId();
    const imported = await importCompanyWorkbook(file.path, listing._id, importId, (batch) =>
      BankCompanyListingEntry.insertMany(batch, { ordered: true }));

    listing.bankId = req.body.bankId;
    listing.activeImportId = importId;
    listing.companyEntries = [];
    listing.companyCount = imported.companyCount;
    listing.status = req.body.status;
    listing.importing = false;
    await listing.save();
    committed = true;
    await audit(req, {
      action: created ? 'CREATE' : 'UPDATE',
      entity: 'bank_company_listing',
      entityId: listing._id,
      meta: { bankId: listing.bankId, companyCount: imported.companyCount, status: listing.status, importedSheets: imported.importedSheets, skippedRows: imported.skippedRows },
    });

    if (previousImportId) {
      setImmediate(() => BankCompanyListingEntry.deleteMany({ importId: previousImportId })
        .catch((error) => console.error('Old company listing import cleanup failed:', error.message)));
    }
    const responseListing = await BankCompanyListing.findById(listing._id).select('-companyEntries').populate('bankId', 'bankName code').lean();
    res.status(created ? 201 : 200).json({
      success: true,
      message: 'Company listing imported',
      data: { ...responseListing, importedSheets: imported.importedSheets, skippedRows: imported.skippedRows },
    });
  } catch (error) {
    if (!committed && importId) {
      try {
        await BankCompanyListingEntry.deleteMany({ importId });
      } catch (cleanupError) {
        console.error('Failed to remove incomplete company listing import:', cleanupError.message);
      }
    }
    if (!committed && listing?._id) {
      if (created) await BankCompanyListing.deleteOne({ _id: listing._id });
      else await BankCompanyListing.updateOne({ _id: listing._id, activeImportId: previousImportId }, { $set: { importing: false } });
    }
    throw error;
  } finally {
    await removeTempFile(file.path);
  }
});

exports.setStatus = asyncHandler(async (req, res) => {
  const listing = await findListing(req.params.id);
  if (listing.importing) throw new ApiError(409, 'Wait for the Excel import to finish before changing its status.');
  listing.status = req.body.status;
  await listing.save();
  await audit(req, { action: 'STATUS_CHANGE', entity: 'bank_company_listing', entityId: listing._id, meta: { status: listing.status } });
  res.json({ success: true, message: `Company listing ${listing.status}`, data: listing });
});

exports.remove = asyncHandler(async (req, res) => {
  const listing = await findListing(req.params.id);
  if (listing.importing) throw new ApiError(409, 'Wait for the Excel import to finish before deleting this listing.');
  listing.deletedAt = new Date();
  await listing.save();
  await audit(req, { action: 'DELETE', entity: 'bank_company_listing', entityId: listing._id, meta: { companyCount: listing.companyCount } });
  res.json({ success: true, message: 'Company listing deleted' });
});

exports.searchPublic = asyncHandler(async (req, res) => {
  const query = req.query.name.trim();
  const listings = await BankCompanyListing.find({ deletedAt: null, status: 'published' })
    .select('bankId activeImportId')
    .populate('bankId', 'bankName')
    .lean();
  const listingByImportId = new Map(
    listings
      .filter((listing) => listing.activeImportId && listing.bankId)
      .map((listing) => [String(listing.activeImportId), listing]),
  );
  const importIds = [...listingByImportId.values()].map((listing) => listing.activeImportId);
  const matches = importIds.length
    ? await BankCompanyListingEntry.find({
      importId: { $in: importIds },
      companyName: query,
    })
      .collation({ locale: 'en', strength: 2 })
      .select('companyName category importId')
      .lean()
    : [];
  const bestByBank = new Map();
  for (const entry of matches) {
    if (!isExactCompanyNameMatch(query, entry.companyName)) continue;
    const listing = listingByImportId.get(String(entry.importId));
    if (!listing?.bankId) continue;
    const key = String(listing.bankId._id);
    if (bestByBank.has(key)) continue;
    bestByBank.set(key, {
      bankName: listing.bankId.bankName,
      companyName: entry.companyName,
      category: entry.category,
      score: 1,
    });
  }
  const results = [...bestByBank.values()].sort((left, right) => left.bankName.localeCompare(right.bankName));
  res.json({ success: true, data: { results } });
});
