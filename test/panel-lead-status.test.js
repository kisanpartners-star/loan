const test = require('node:test');
const assert = require('node:assert/strict');
const updatePanelLeadStatus = require('../src/utils/panelLeadStatus');

test('allows an assigned reviewer to reject an application after DSA apply', () => {
  const application = {
    appliedAt: new Date(),
    reviewStatus: 'eligible',
    applicationStatus: 'applied',
  };

  updatePanelLeadStatus(application, 'rejected', 'Policy conditions not met');

  assert.equal(application.reviewStatus, 'eligible');
  assert.equal(application.applicationStatus, 'rejected');
  assert.equal(application.disposition, 'Policy conditions not met');
});

test('prevents a second eligibility decision before DSA apply', () => {
  const application = { reviewStatus: 'eligible', applicationStatus: 'not_applied' };

  assert.throws(() => updatePanelLeadStatus(application, 'rejected', ''), { status: 409 });
  assert.equal(application.reviewStatus, 'eligible');
});
