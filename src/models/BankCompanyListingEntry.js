const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  listingId: { type: mongoose.Schema.Types.ObjectId, ref: 'BankCompanyListing', required: true },
  importId: { type: mongoose.Schema.Types.ObjectId, required: true },
  companyName: { type: String, required: true, trim: true, maxlength: 200 },
  category: { type: String, required: true, trim: true, maxlength: 120 },
  normalizedName: { type: String, required: true },
  searchPrefixes: { type: [String], required: true },
}, { timestamps: false });

schema.index({ importId: 1, normalizedName: 1 });
schema.index({ importId: 1, companyName: 1 }, { collation: { locale: 'en', strength: 2 } });
schema.index({ importId: 1, searchPrefixes: 1 });
schema.index({ listingId: 1, importId: 1 });

module.exports = mongoose.model('BankCompanyListingEntry', schema);
