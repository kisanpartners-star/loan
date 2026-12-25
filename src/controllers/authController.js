const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const Company = require('../models/Company');
const Bank = require('../models/Bank');
const BankRegistration = require('../models/BankRegistration');
const SalesManager = require('../models/SalesManager');
const Setting = require('../models/Setting');
const DsaApplication = require('../models/DsaApplication');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { comparePassword, hashPassword } = require('../utils/password');
const { hash, signAccess, signRefresh, setAuthCookies, clearAuthCookies } = require('../utils/tokens');
const { audit } = require('../utils/audit');
const { companyBlockReason, userBlockReason, parentBlockReason } = require('../services/accessService');
const { sendPasswordOtp } = require('../services/mailService');
const GLOBAL_ROLES = ['boss', 'bankPortal', 'salesManager'];

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const OTP_TTL_MINUTES = 10;
const OTP_RESEND_SECONDS = 60;
const safeUser = (u) => ({ id: u._id, role: u.role, name: u.name, email: u.email, loginId: u.loginId, phone: u.phone, companyId: u.companyId, status: u.status, mustChangePassword: u.mustChangePassword, lastLoginAt: u.lastLoginAt });
const safeCompany = (c) => c && ({ id: c._id, name: c.name, slug: c.slug, brandName: c.brandName, brandTagline: c.brandTagline, logoUrl: c.logoUrl });
const otpHash = (userId, otp) => crypto.createHmac('sha256', env.refreshSecret).update(`${userId}:${otp}`).digest('hex');

function resetUserFilter(role, company, companySlug, email) {
  return {
    role,
    ...(company ? { companyId: company._id } : companySlug ? { companyId: null } : ['admin', 'dsa'].includes(role) ? {} : { companyId: null }),
    email,
    deletedAt: null,
  };
}

async function findResetUser(role, company, companySlug, email) {
  const user = await User.findOne(resetUserFilter(role, company, companySlug, email))
    .select('+resetOtpHash +resetOtpExpires');
  if (user || role !== 'bankPortal') return user;
  const bankProfiles = await Bank.find({ email, registrationId: { $ne: null }, deletedAt: null }).select('userId').lean();
  const users = await User.find({
    _id: { $in: bankProfiles.map((profile) => profile.userId) },
    role: 'bank',
    email,
    deletedAt: null,
  }).select('+resetOtpHash +resetOtpExpires');
  return users.length === 1 ? users[0] : null;
}

async function issueSession(req, res, user) {
  const access = signAccess(user);
  const refresh = signRefresh(user);
  const decoded = jwt.decode(refresh);
  const now = Date.now();
  const kept = (user.refreshTokens || []).filter((t) => t.expiresAt.getTime() > now).slice(-4);
  kept.push({ hash: hash(refresh), expiresAt: new Date(decoded.exp * 1000) });
  user.refreshTokens = kept;
  await user.save();
  setAuthCookies(res, access, refresh);
}

exports.login = asyncHandler(async (req, res) => {
  const { role, companySlug, identifier, password } = req.body;
  let company = null;
  if (!GLOBAL_ROLES.includes(role) && companySlug) {
    company = await Company.findOne({ slug: companySlug, deletedAt: null });
    if (!company || company.status === 'draft') throw new ApiError(404, 'Company panel not found');
  }
  const id = identifier.toLowerCase();
  let user;
  let verifiedBankLogin = false;
  const fail = async (status, msg, why) => {
    await audit(req, { action: 'LOGIN_FAILED', entity: 'auth', meta: { identifier, role, why }, success: false, user: user || { role, name: identifier }, companyId: company ? company._id : null });
    throw new ApiError(status, msg);
  };
  if (!GLOBAL_ROLES.includes(role) && !companySlug && ['admin', 'dsa'].includes(role)) {
    const candidates = await User.find({ role, deletedAt: null, $or: [{ email: id }, { loginId: identifier }] }).select('+passwordHash +refreshTokens');
    const matches = [];
    for (const candidate of candidates) {
      if (await comparePassword(password, candidate.passwordHash)) matches.push(candidate);
    }
    if (matches.length > 1) return fail(409, 'These credentials match more than one account. Contact your administrator.', 'ambiguous_account');
    user = matches[0] || candidates[0];
    if (user?.companyId) company = await Company.findOne({ _id: user.companyId, deletedAt: null });
  } else {
    user = await User.findOne({ role, companyId: company ? company._id : null, deletedAt: null, $or: [{ email: id }, { loginId: identifier }] }).select('+passwordHash +refreshTokens');
  }
  if (role === 'bankPortal') {
    const bankProfiles = await Bank.find({ email: id, registrationId: { $ne: null }, deletedAt: null }).select('userId companyId registrationId status').lean();
    const candidates = await User.find({
      _id: { $in: bankProfiles.map((bank) => bank.userId) },
      role: 'bank',
      email: id,
      deletedAt: null,
    }).select('+passwordHash +refreshTokens');
    const matchingUsers = [];
    for (const candidate of candidates) {
      if (await comparePassword(password, candidate.passwordHash)) matchingUsers.push(candidate);
    }
    const portalPasswordMatches = user && await comparePassword(password, user.passwordHash);
    if (matchingUsers.length > 1 || (matchingUsers.length === 1 && portalPasswordMatches)) {
      return fail(409, 'These credentials match more than one bank account. Sign in from the company Bank login page.', 'ambiguous_bank_account');
    }
    if (matchingUsers.length === 1) {
      user = matchingUsers[0];
      const bank = bankProfiles.find((profile) => String(profile.userId) === String(user._id));
      company = await Company.findOne({ _id: user.companyId, deletedAt: null });
      const companyReason = companyBlockReason(company);
      if (companyReason) return fail(403, companyReason, 'company_status');
      verifiedBankLogin = true;
      if (user.status === 'pending' && bank?.status === 'pending') {
        const registration = await BankRegistration.findOne({ _id: bank.registrationId, deletedAt: null });
        if (registration?.status === 'pending' && !registration.accountDisabled) {
          user.status = 'active';
          bank.status = 'active';
          registration.status = 'active';
          await Promise.all([user.save(), Bank.updateOne({ _id: bank._id }, { status: 'active' }), registration.save()]);
        }
      }
    } else if (!user && candidates.length === 1) {
      user = candidates[0];
    }
  }
  if (!user && role === 'salesManager') {
    const managers = await SalesManager.find({ employeeId: identifier, deletedAt: null }).select('userId').lean();
    const candidates = await User.find({ _id: { $in: managers.map((manager) => manager.userId) }, role, deletedAt: null })
      .select('+passwordHash +refreshTokens');
    const matching = [];
    for (const candidate of candidates) {
      if (await comparePassword(password, candidate.passwordHash)) matching.push(candidate);
    }
    if (matching.length > 1) return fail(409, 'This employee ID matches multiple accounts. Sign in with your email address.', 'ambiguous_employee_id');
    if (matching.length === 1) user = matching[0];
    else if (candidates.length === 1) user = candidates[0];
  }
  if (!user) return fail(401, 'Invalid credentials', 'unknown_user');
  if (user.lockUntil && user.lockUntil > new Date()) {
    const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
    return fail(423, `Account locked after repeated failures. Try again in ${mins} minute(s).`, 'locked');
  }
  if (!verifiedBankLogin && !(await comparePassword(password, user.passwordHash))) {
    user.failedAttempts += 1;
    if (user.failedAttempts >= MAX_ATTEMPTS) { user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60000); user.failedAttempts = 0; }
    await user.save();
    return fail(401, 'Invalid credentials', 'bad_password');
  }
  if (company) { const cb = companyBlockReason(company); if (cb) return fail(403, cb, 'company_status'); }
  const pendingDsaApplication = role === 'dsa' && user.status === 'pending'
    && await DsaApplication.exists({ userId: user._id, status: 'pending' });
  if (['admin', 'dsa'].includes(role) && user.status !== 'pending' && !user.companyId) {
    return fail(403, 'Your company account is unavailable. Contact the platform administrator.', 'missing_company');
  }
  if (user.companyId && !company) return fail(403, 'Your company account is unavailable. Contact the platform administrator.', 'missing_company');
  const ub = pendingDsaApplication ? null : userBlockReason(user);
  if (ub) return fail(403, ub, 'user_status');
  const pb = await parentBlockReason(user);
  if (pb) return fail(403, pb, 'parent_status');

  user.failedAttempts = 0; user.lockUntil = null; user.lastLoginAt = new Date(); user.lastLoginIp = req.ip;
  await issueSession(req, res, user);
  await audit(req, { action: 'LOGIN', entity: 'auth', user, companyId: user.companyId });
  res.json({ success: true, message: 'Signed in', data: { user: safeUser(user), company: safeCompany(company) } });
});

exports.refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.bz_refresh;
  if (!token) throw new ApiError(401, 'Session expired');
  let payload;
  try { payload = jwt.verify(token, env.refreshSecret); } catch (e) { clearAuthCookies(res); throw new ApiError(401, 'Session expired'); }
  const user = await User.findOne({ _id: payload.sub, deletedAt: null }).select('+refreshTokens');
  if (!user) { clearAuthCookies(res); throw new ApiError(401, 'Session expired'); }
  const h = hash(token);
  const idx = user.refreshTokens.findIndex((t) => t.hash === h);
  if (idx < 0) { // reuse of a rotated token => revoke every session
    user.refreshTokens = []; await user.save(); clearAuthCookies(res);
    throw new ApiError(401, 'Session expired');
  }
  user.refreshTokens.splice(idx, 1);
  const pendingDsaApplication = user.role === 'dsa' && user.status === 'pending'
    && await DsaApplication.exists({ userId: user._id, status: 'pending' });
  const ub = pendingDsaApplication ? null : userBlockReason(user);
  let cb = null;
  if (!GLOBAL_ROLES.includes(user.role) && !pendingDsaApplication) cb = companyBlockReason(await Company.findById(user.companyId));
  if (ub || cb) { await user.save(); clearAuthCookies(res); throw new ApiError(403, ub || cb); }
  await issueSession(req, res, user);
  res.json({ success: true, message: 'Token refreshed' });
});

exports.logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.bz_refresh;
  if (token) {
    try {
      const p = jwt.verify(token, env.refreshSecret);
      await User.updateOne({ _id: p.sub }, { $pull: { refreshTokens: { hash: hash(token) } } });
    } catch (e) { /* token already invalid */ }
  }
  if (req.user) await audit(req, { action: 'LOGOUT', entity: 'auth' });
  clearAuthCookies(res);
  res.json({ success: true, message: 'Signed out' });
});

exports.me = asyncHandler(async (req, res) => {
  const boss = await Setting.findOne({ key: 'boss' });
  res.json({ success: true, data: { user: safeUser(req.user), company: safeCompany(req.company), boss: boss && { logoUrl: boss.logoUrl, footerLogoUrl: boss.footerLogoUrl, logoText: boss.logoText, seoTitle: boss.seoTitle, mainHeading: boss.mainHeading } } });
});

exports.changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash +refreshTokens');
  if (!(await comparePassword(currentPassword, user.passwordHash))) throw new ApiError(400, 'Current password is incorrect');
  if (await comparePassword(newPassword, user.passwordHash)) throw new ApiError(400, 'New password must be different from the current one');
  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  user.mustChangePassword = false;
  user.refreshTokens = [];
  await issueSession(req, res, user);
  await audit(req, { action: 'PASSWORD_CHANGE', entity: 'user', entityId: user._id });
  res.json({ success: true, message: 'Password updated' });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const { role, companySlug, email } = req.body;
  const generic = { success: true, message: 'If the account exists, a verification code has been sent to the email. It is valid for 10 minutes.' };
  let company = null;
  if (!GLOBAL_ROLES.includes(role) && companySlug) { company = await Company.findOne({ slug: companySlug, deletedAt: null }); if (!company) return res.json(generic); }
  const user = await findResetUser(role, company, companySlug, email);
  if (!user) return res.json(generic);
  if (!company && user.companyId) company = await Company.findById(user.companyId);
  if (user.resetOtpSentAt && Date.now() - user.resetOtpSentAt.getTime() < OTP_RESEND_SECONDS * 1000) return res.json(generic);
  const otp = String(crypto.randomInt(100000, 1000000));
  user.resetOtpHash = otpHash(user._id, otp);
  user.resetOtpExpires = new Date(Date.now() + OTP_TTL_MINUTES * 60000);
  user.resetOtpAttempts = 0;
  user.resetOtpSentAt = new Date();
  await user.save();
  const setting = await Setting.findOne({ key: 'boss' });
  const brand = {
    name: company ? company.brandName || company.name : setting?.mainHeading || 'Banks Zone',
    tagline: company?.brandTagline || '',
    logoUrl: company?.logoUrl || setting?.logoUrl || '',
    provider: setting?.logoText || 'Today Technologies Pvt Ltd',
    phone: company?.phone || env.mailContact.phone,
    email: company?.email || env.mailContact.email,
    address: company?.address || env.mailContact.address,
    location: company ? [company.district, company.state].filter(Boolean).join(', ') : '',
    baseUrl: env.clientUrls[0],
  };
  try {
    await sendPasswordOtp({ to: user.email, otp, brand });
  } catch (error) {
    user.resetOtpHash = undefined;
    user.resetOtpExpires = undefined;
    user.resetOtpAttempts = 0;
    user.resetOtpSentAt = undefined;
    await user.save();
    throw error;
  }
  await audit(req, { action: 'PASSWORD_RESET_REQUEST', entity: 'user', entityId: user._id, user });
  res.json(generic);
});

exports.resetPasswordWithOtp = asyncHandler(async (req, res) => {
  const { role, companySlug, email, otp, password } = req.body;
  let company = null;
  if (!GLOBAL_ROLES.includes(role) && companySlug) {
    company = await Company.findOne({ slug: companySlug, deletedAt: null });
    if (!company) throw new ApiError(400, 'The code is invalid or has expired. Request a new code.');
  }
  const user = await findResetUser(role, company, companySlug, email);
  if (!user || !user.resetOtpHash) throw new ApiError(400, 'The code is invalid or has expired. Request a new code.');
  if (user.resetOtpAttempts >= MAX_ATTEMPTS) {
    user.resetOtpHash = undefined;
    user.resetOtpExpires = undefined;
    user.resetOtpAttempts = 0;
    await user.save();
    throw new ApiError(400, 'Too many incorrect codes. Request a new code.');
  }
  if (!user.resetOtpExpires || user.resetOtpExpires <= new Date() || user.resetOtpHash !== otpHash(user._id, otp)) {
    user.resetOtpAttempts += 1;
    if (user.resetOtpAttempts >= MAX_ATTEMPTS || (user.resetOtpExpires && user.resetOtpExpires <= new Date())) {
      user.resetOtpHash = undefined;
      user.resetOtpExpires = undefined;
      user.resetOtpAttempts = 0;
    }
    await user.save();
    throw new ApiError(400, 'The code is invalid or has expired. Request a new code.');
  }
  user.passwordHash = await hashPassword(password);
  user.passwordChangedAt = new Date();
  user.mustChangePassword = false;
  user.resetOtpHash = undefined;
  user.resetOtpExpires = undefined;
  user.resetOtpAttempts = 0;
  user.resetOtpSentAt = undefined;
  user.resetTokenHash = undefined;
  user.resetTokenExpires = undefined;
  user.refreshTokens = [];
  user.failedAttempts = 0;
  user.lockUntil = null;
  await user.save();
  await audit(req, { action: 'PASSWORD_RESET', entity: 'user', entityId: user._id, user });
  res.json({ success: true, message: 'Password reset. You can sign in now.' });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const user = await User.findOne({ resetTokenHash: hash(req.body.token), resetTokenExpires: { $gt: new Date() }, deletedAt: null }).select('+resetTokenHash +resetTokenExpires +refreshTokens');
  if (!user) throw new ApiError(400, 'Reset link is invalid or has expired');
  user.passwordHash = await hashPassword(req.body.password);
  user.passwordChangedAt = new Date();
  user.mustChangePassword = false;
  user.resetTokenHash = undefined; user.resetTokenExpires = undefined;
  user.resetOtpHash = undefined; user.resetOtpExpires = undefined; user.resetOtpAttempts = 0; user.resetOtpSentAt = undefined;
  user.refreshTokens = []; user.failedAttempts = 0; user.lockUntil = null;
  await user.save();
  await audit(req, { action: 'PASSWORD_RESET', entity: 'user', entityId: user._id, user });
  res.json({ success: true, message: 'Password reset. You can sign in now.' });
});
