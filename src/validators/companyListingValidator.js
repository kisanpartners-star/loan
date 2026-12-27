const { Joi, objectId } = require('./common');

exports.status = Joi.object({
  status: Joi.string().valid('draft', 'published').required(),
});

exports.import = Joi.object({
  bankId: objectId.required(),
  status: Joi.string().valid('draft', 'published').default('draft'),
  listingId: objectId.allow(''),
});

exports.search = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
});
