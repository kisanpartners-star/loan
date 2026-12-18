const { Joi, objectId } = require('./common');

exports.assignmentOptions = Joi.object({
  loanType: Joi.string().trim().min(2).max(80).required(),
});

exports.submit = Joi.object({
  bankAssignments: Joi.array().items(Joi.object({
    bankId: objectId.required(),
    bankRegistrationId: objectId.required(),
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
