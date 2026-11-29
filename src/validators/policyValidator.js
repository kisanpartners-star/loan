const { Joi, objectId } = require('./common');
const companyCategory = Joi.object({
  companyName: Joi.string().trim().min(1).max(200).required(),
  category: Joi.string().trim().min(1).max(120).required(),
});
exports.upsert = Joi.object({
  title: Joi.string().trim().min(2).max(160).required(),
  loanTypeId: objectId.required(),
  bankId: objectId.required(),
  details: Joi.object().pattern(
    Joi.string().max(80),
    Joi.alternatives().try(
      Joi.string().allow('').max(5000),
      Joi.array().items(Joi.string().max(500)).max(250),
      Joi.array().items(companyCategory).max(2000),
    ),
  ).max(100).default({}),
  content: Joi.string().allow('').max(100000).default(''),
  status: Joi.string().valid('draft', 'published').default('draft'),
});
exports.status = Joi.object({ status: Joi.string().valid('draft', 'published').required() });
