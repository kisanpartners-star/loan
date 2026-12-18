const ApiError = require('./ApiError');

module.exports = function updatePanelLeadStatus(application, action, note) {
  if (!application.appliedAt) {
    if (!['eligible', 'rejected'].includes(action) || application.reviewStatus !== 'pending_review') {
      throw new ApiError(409, 'This eligibility decision has already been recorded');
    }
    application.reviewStatus = action;
  } else {
    if (!['in_review', 'documentation_pending', 'approved', 'rejected', 'disbursed'].includes(action)) {
      throw new ApiError(409, 'Application status can be changed only after the DSA applies');
    }
    application.applicationStatus = action;
  }
  application.disposition = note || '';
};
