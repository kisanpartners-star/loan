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
const matchCompanyName = require('../utils/companyNameMatch');
const { normalize, similarity } = require('../utils/companyNameMatch');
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

const prefixVariants = (value) => {
  const prefix = normalize(value).slice(0, 4);
  const variants = new Set([prefix]);
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let index = 0; index < prefix.length; index += 1) {
    variants.add(prefix.slice(0, index) + prefix.slice(index + 1));
    for (const character of alphabet) {
      variants.add(prefix.slice(0, index) + character + prefix.slice(index + 1));
    }
  }
  return [...variants].filter(Boolean);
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
    .select('bankId companyEntries activeImportId')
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
  const importIds = listings.map((listing) => listing.activeImportId).filter(Boolean);
  if (importIds.length) {
    const normalizedQuery = normalize(query);
    const exact = await BankCompanyListingEntry.find({ importId: { $in: importIds }, normalizedName: normalizedQuery })
      .select('companyName category normalizedName listingId')
      .limit(2000)
      .lean();
    const candidates = await BankCompanyListingEntry.find({
      importId: { $in: importIds },
      searchPrefixes: { $in: prefixVariants(query) },
    })
      .select('companyName category normalizedName listingId')
      .limit(5000)
      .maxTimeMS(15000)
      .lean();
    const listingById = new Map(listings.map((listing) => [String(listing._id), listing]));
    const seenRows = new Set();
    for (const entry of [...exact, ...candidates]) {
      if (seenRows.has(String(entry._id))) continue;
      seenRows.add(String(entry._id));
      const listing = listingById.get(String(entry.listingId));
      if (!listing?.bankId) continue;
      const score = similarity(query, entry.companyName);
      if (score < 0.75) continue;
      const key = String(listing.bankId._id);
      const current = bestByBank.get(key);
      if (!current || score > current.score) {
        bestByBank.set(key, {
          bankName: listing.bankId.bankName,
          companyName: entry.companyName,
          category: entry.category,
          score,
        });
      }
    }
  }
  const results = [...bestByBank.values()].sort((left, right) => right.score - left.score);
  res.json({ success: true, data: { results } });
});
