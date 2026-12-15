const { flows } = require('../loanFormConfig');

const sanitizeValue = (value) => {
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, sanitizeValue(item)]));
  }
  if (typeof value === 'string') return value.trim();
  return value;
};

const collectConfigs = (flow) => {
  const allFields = [];
  (flows[flow]?.steps || []).forEach((step) => {
    step.sections?.forEach((section) => {
      section.fields?.forEach((field) => allFields.push(field));
    });
  });
  return allFields;
};

const valueMatches = (value, expected) => {
  if (expected === undefined || expected === null) return true;
  if (typeof expected === 'object' && expected.field) return value === expected.equals;
  return value === expected;
};

const fieldVisible = (field, formData) => {
  if (!field.showIf) return true;
  const target = field.showIf.field;
  if (!target) return true;
  return valueMatches(formData?.[target], field.showIf.equals);
};

const validateSingleField = (field, value) => {
  if (field.type === 'checkbox' || field.type === 'multi-checkbox') return true;
  if (value === undefined || value === null || value === '') return !field.required;
  if (field.validation?.pattern) {
    const regex = new RegExp(field.validation.pattern, 'i');
    return regex.test(String(value));
  }
  if (field.validation?.min !== undefined && Number(value) < field.validation.min) return false;
  if (field.validation?.max !== undefined && Number(value) > field.validation.max) return false;
  if (field.type === 'number' && Number.isNaN(Number(value))) return false;
  return true;
};

const validateAgainstConfig = (flow, formData, documents = []) => {
  const errors = [];
  collectConfigs(flow).forEach((field) => {
    if (!fieldVisible(field, formData)) return;
    const value = formData[field.name];
    const fileUploaded = field.type === 'file' && documents.some((document) => document.key === (field.fileKey || field.name));
    if (field.required && !fileUploaded && !validateSingleField(field, value)) {
      errors.push({ field: field.name, message: `${field.label || field.name} is required` });
    }
    if (field.type !== 'file' && value !== undefined && value !== null && value !== '' && !validateSingleField(field, value)) {
      errors.push({ field: field.name, message: `${field.label || field.name} is invalid` });
    }
  });
  return errors;
};

module.exports = { sanitizeValue, validateAgainstConfig };
