const { Joi, objectId, phone } = require('./common');

const managerFields = {
  fullName: Joi.string().trim().min(2).max(120).allow('', null),
  mobileNumber: phone.allow('', null),
  email: Joi.string().email().lowercase().trim().max(254).allow('', null),
  role: Joi.string().valid('SM', 'ASM', 'RH', 'South Head', 'Area Manager', 'Other').allow('', null),
  customRole: Joi.string().trim().max(120).allow('', null),
};

const completeManager = Joi.object({
  fullName: Joi.string().trim().min(2).max(120).required(),
  mobileNumber: phone.required(),
  email: Joi.string().email().lowercase().trim().max(254).required(),
  role: Joi.string().valid('SM', 'ASM', 'RH', 'South Head', 'Area Manager', 'Other').required(),
  customRole: Joi.string().trim().max(120).allow('', null),
});

exports.save = Joi.object({
  policyBankId: objectId.allow('', null),
  loanTypeId: objectId.allow('', null),
  location: Joi.string().trim().max(120).allow('', null).default(''),
  managers: Joi.array().items(Joi.object(managerFields)).max(30).default([]),
  saveAsDraft: Joi.boolean().required(),
}).when(Joi.object({ saveAsDraft: Joi.valid(false) }).unknown(), {
  then: Joi.object({
    policyBankId: objectId.required(),
    loanTypeId: objectId.required(),
    managers: Joi.array().items(completeManager).min(1).max(30).required(),
  }),
}).custom((value, helpers) => {
  if (value.saveAsDraft) return value;
  const incompleteManager = value.managers.find((manager) => (
    !manager.fullName?.trim()
    || !manager.mobileNumber?.trim()
    || !manager.email?.trim()
    || !manager.role
    || (manager.role === 'Other' && !manager.customRole?.trim())
  ));
  if (incompleteManager) {
    return helpers.error('any.custom', { message: 'Complete every manager detail and provide a Relational Manager (RM) title for Other roles' });
  }
  return value;
}).messages({ 'any.custom': '{{#message}}' });

exports.status = Joi.object({ action: Joi.string().valid('enable', 'block', 'draft').required() });
