const test = require('node:test');
const assert = require('node:assert/strict');
const filterByEligibility = require('../src/utils/bankPolicyEligibility');

test('only returns bank registrations scoring at least 20 percent', () => {
  const registrations = [{ _id: 'bank-19' }, { _id: 'bank-20' }, { _id: 'bank-80' }];
  const scores = [
    { registrationId: 'bank-19', score: 19 },
    { registrationId: 'bank-20', score: 20 },
    { registrationId: 'bank-80', score: 80 },
  ];

  assert.deepEqual(filterByEligibility(registrations, scores).map(({ registration }) => registration._id), ['bank-20', 'bank-80']);
});

test('does not include a registration without a matching score', () => {
  assert.deepEqual(filterByEligibility([{ _id: 'bank-1' }], []), []);
});
