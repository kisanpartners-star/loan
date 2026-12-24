const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/waytoloans_test';

const app = require('../src/app');
const { normalizeIpPort } = require('../src/middleware/rateLimit');
const CustomerLead = require('../src/models/CustomerLead');
const smRegistrationValidator = require('../src/validators/smRegistrationValidator');
const authValidator = require('../src/validators/authValidator');

test('allows incomplete SM details in drafts but requires an RM title for Other roles', () => {
  const draft = smRegistrationValidator.save.validate({
    saveAsDraft: true,
    managers: [{ fullName: '', mobileNumber: '', email: '', role: 'SM', customRole: '' }],
  });
  assert.equal(draft.error, undefined);

  const complete = {
    policyBankId: '507f1f77bcf86cd799439011',
    loanTypeId: '507f1f77bcf86cd799439012',
    managers: [{ fullName: 'Alex Doe', mobileNumber: '1234567890', email: 'alex@example.com', role: 'Other', customRole: '' }],
    saveAsDraft: false,
  };
  assert.match(smRegistrationValidator.save.validate(complete).error.message, /Relational Manager \(RM\)/);
  assert.equal(smRegistrationValidator.save.validate({
    ...complete,
    managers: [{ ...complete.managers[0], customRole: 'Relational Manager' }],
  }).error, undefined);
});

test('allows an incomplete customer lead to be saved as a draft', () => {
  const lead = new CustomerLead({
    createdBy: '507f1f77bcf86cd799439011',
    createdRole: 'dsa',
    status: 'draft',
    bankApplications: [{ bankId: null }],
  });
  assert.equal(lead.validateSync(), undefined);
});

test('normalizes a valid forwarded IPv4 address with a port', () => {
  assert.equal(normalizeIpPort('173.252.83.12:47834'), '173.252.83.12');
});

test('validates panel-scoped OTP password resets and rejects malformed codes', () => {
  const reset = {
    role: 'connector',
    companySlug: 'north-bank',
    email: 'person@example.com',
    otp: '123456',
    password: 'StrongPass1!',
    confirmPassword: 'StrongPass1!',
  };
  assert.equal(authValidator.resetOtp.validate(reset).error, undefined);
  assert.match(authValidator.resetOtp.validate({ ...reset, otp: '12ab56' }).error.message, /6-digit code/);
  assert.match(authValidator.resetOtp.validate({ ...reset, confirmPassword: 'DifferentPass1!' }).error.message, /Passwords do not match/);
});

test('preserves valid IP addresses and rejects malformed port-bearing addresses', () => {
  assert.equal(normalizeIpPort('173.252.83.12'), '173.252.83.12');
  assert.equal(normalizeIpPort('[2001:db8::1]:47834'), '2001:db8::1');
  assert.equal(normalizeIpPort('173.252.83.999:47834'), '173.252.83.999:47834');
  assert.equal(normalizeIpPort('2001:db8::1'), '2001:db8::1');
});

test('serves built assets and returns 404 for missing assets', async (t) => {
  const dist = path.join(__dirname, '..', 'dist');
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const scriptPath = html.match(/src="([^"]+\.js)"/)?.[1];
  const stylePath = html.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(scriptPath, 'built HTML should reference a JavaScript bundle');
  assert.ok(stylePath, 'built HTML should reference a CSS bundle');

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const homeResponse = await fetch(baseUrl);
  assert.equal(homeResponse.status, 200);
  assert.match(homeResponse.headers.get('content-type'), /text\/html/);

  const scriptResponse = await fetch(new URL(scriptPath, baseUrl));
  assert.equal(scriptResponse.status, 200);
  assert.match(scriptResponse.headers.get('content-type'), /javascript/);

  const styleResponse = await fetch(new URL(stylePath, baseUrl));
  assert.equal(styleResponse.status, 200);
  assert.match(styleResponse.headers.get('content-type'), /text\/css/);

  const missingResponse = await fetch(`${baseUrl}/assets/not-found.js`);
  assert.equal(missingResponse.status, 404);
  assert.match(missingResponse.headers.get('content-type'), /text\/plain/);
});

test('returns unavailable health while MongoDB is disconnected', async (t) => {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const originalWarn = console.warn;
  const originalError = console.error;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  console.error = (...args) => warnings.push(args.join(' '));

  let response;
  let apiResponse;
  try {
    response = await fetch(`${baseUrl}/api/health`, {
      headers: { 'x-forwarded-for': '173.252.83.12:47834' },
    });
    apiResponse = await fetch(`${baseUrl}/api/auth/me`);
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { success: false, status: 'unavailable' });
  assert.equal(apiResponse.status, 503);
  assert.deepEqual(await apiResponse.json(), { success: false, message: 'Database temporarily unavailable' });
  assert.doesNotMatch(warnings.join('\n'), /ERR_ERL_INVALID_IP_ADDRESS/);
});
