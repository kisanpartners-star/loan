const test = require('node:test');
const assert = require('node:assert/strict');
const filterByEligibility = require('../src/utils/bankPolicyEligibility');
const matchCompanyName = require('../src/utils/companyNameMatch');
const { isExactCompanyNameMatch } = require('../src/utils/companyNameMatch');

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

test('matches company names despite common legal suffixes and small spelling errors', () => {
  const match = matchCompanyName('Acme Technolgies Pvt Ltd', [
    { companyName: 'ACME Technologies Private Limited', category: 'A' },
  ]);

  assert.equal(match.companyName, 'ACME Technologies Private Limited');
  assert.equal(match.category, 'A');
  assert.ok(match.score >= 0.75);
});

test('does not match unrelated company names', () => {
  assert.equal(matchCompanyName('Northstar Foods', [
    { companyName: 'Acme Technologies', category: 'A' },
  ]), null);
});

test('public company lookup requires a full exact name but ignores capitalization', () => {
  assert.equal(isExactCompanyNameMatch('ACME Technologies', 'Acme Technologies'), true);
  assert.equal(isExactCompanyNameMatch(' tech ', 'Acme Technologies'), false);
  assert.equal(isExactCompanyNameMatch('Acme Technolgies', 'Acme Technologies'), false);
  assert.equal(isExactCompanyNameMatch('Acme Technologies Ltd', 'Acme Technologies'), false);
});
