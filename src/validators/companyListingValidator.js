const { Joi, objectId } = require('./common');

const entry = Joi.object({
  companyName: Joi.string().trim().min(1).max(200).required(),
  category: Joi.string().trim().min(1).max(120).required(),
});

exports.upsert = Joi.object({
  bankId: objectId.required(),
  companyEntries: Joi.array().items(entry).min(1).max(2000).required(),
  status: Joi.string().valid('draft', 'published').default('draft'),
});

exports.status = Joi.object({
  status: Joi.string().valid('draft', 'published').required(),
});

exports.search = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
});
