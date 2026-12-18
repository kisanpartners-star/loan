const { Joi, objectId } = require('./common');

exports.submit = Joi.object({
  bankAssignments: Joi.array().items(Joi.object({
    policyBankId: objectId.required(),
    bankId: objectId.allow(null, ''),
    bankRegistrationId: objectId.allow(null, ''),
    smRegistrationId: objectId.required(),
    managerIds: Joi.array().items(objectId).min(1).max(30).required(),
    employeeUserIds: Joi.array().items(objectId).max(50).default([]),
  })).min(1).max(20),
});

exports.status = Joi.object({
  action: Joi.string().valid('eligible', 'rejected', 'in_review', 'documentation_pending', 'approved', 'disbursed').required(),
  note: Joi.string().trim().max(2000).allow('').default(''),
});

exports.message = Joi.object({
  text: Joi.string().trim().min(1).max(4000).required(),
});
