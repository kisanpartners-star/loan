const { Joi } = require('./common');

exports.create = Joi.object({
  bankName: Joi.string().trim().min(2).max(120).required(),
});
