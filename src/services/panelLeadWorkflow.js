const Bank = require('../models/Bank');
const BankRegistration = require('../models/BankRegistration');
const Company = require('../models/Company');
const LoanType = require('../models/LoanType');
const PanelLead = require('../models/PanelLead');
const Policy = require('../models/Policy');
const PolicyBank = require('../models/PolicyBank');
const SMRegistration = require('../models/SMRegistration');
const SalesManager = require('../models/SalesManager');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const { eligibleBanks, getBossRegisteredBanks, normalizeLoanType } = require('../controllers/connectorController');
const bankTeam = require('./bankTeam');
const bankPolicyEligibility = require('../utils/bankPolicyEligibility');
const matchCompanyName = require('../utils/companyNameMatch');

const publicApplication = (application) => {
  const { reviewerUserIds, ...visible } = application.toObject ? application.toObject() : application;
  return visible;
};

const applicantForScoring = (lead) => {
  const data = lead.formData || {};
  const first = (...values) => values.find((value) => value !== undefined && value !== null && value !== '');
  const numeric = (value) => {
    if (value === undefined || value === null || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  };
  const existingLoans = Array.isArray(data.existingLoans) ? data.existingLoans.map((loan) => ({
    loanType: loan.loanType || '',
    bankName: loan.bankName || '',
    emi: numeric(loan.emi) || 0,
  })) : [];
  return {
    loanType: lead.loanType,
    personalDetails: {
      dateOfBirth: first(data.dob, data.applicantDob, data.dateOfBirth),
      presentAddress: first(data.presentAddress, data.businessAddress, data.residentialAddress, ''),
      presentPincode: first(data.presentPincode, data.pincode, ''),
      permanentAddress: first(data.permanentAddress, ''),
      permanentPincode: first(data.permanentPincode, ''),
    },
    incomeDetails: {
      employmentType: first(data.employmentType, data.incomeType, data.companyType, ''),
      companyName: first(data.companyName, data.employerName, ''),
      netSalary: numeric(first(data.netSalary, data.monthlyIncome, data.monthlyIncomeAmount)),
      grossSalary: numeric(first(data.grossSalary, data.annualIncome)),
    },
    requestedLoanAmount: numeric(data.requestedLoanAmount),
    requestedTenureMonths: numeric(data.requestedTenureMonths),
    proposedEmi: numeric(first(data.proposedEmi, data.expectedEmi)),
    latestCibilScore: numeric(first(data.latestCibil, data.businessLatestCibil, data.latestCibilScore)),
    existingLoans,
  };
};

const documentCategoriesForScoring = (documents) => documents.map((document) => {
  const key = String(document.key || '').toLowerCase();
  if (key.includes('pan')) return 'panCard';
  if (key.includes('aadhaar') || key.includes('aadhar')) return 'aadhaarCard';
  if (key.includes('payslip') || key.includes('salary')) return 'payslip';
  if (key.includes('bankstatement')) return 'bankStatement';
  if (key.includes('form16')) return 'form16';
  if (key.includes('form26as')) return 'form26as';
  if (key.includes('pf')) return 'pfStatement';
  return key;
});

exports.publicApplication = publicApplication;

exports.assignmentOptions = async (leadOrLoanType) => {
  const lead = typeof leadOrLoanType === 'string' ? null : leadOrLoanType;
  const loanTypeName = lead?.loanType || leadOrLoanType;
  const loanType = await LoanType.findOne({ name: loanTypeName, deletedAt: null, status: 'published' }).select('_id name').lean();
  if (!loanType) throw new ApiError(422, 'Select a currently published loan type');

  const activeRegistrations = (await getBossRegisteredBanks()).filter((registration) => (
    registration.status === 'active'
    && !registration.accountDisabled
    && registration.accountStatus === 'active'
  ));
  const [banks, policyBanks, companies, policies] = await Promise.all([
    Bank.find({ _id: { $in: activeRegistrations.map((registration) => registration.bankId) }, deletedAt: null, status: 'active' })
      .select('_id bankName companyId userId').lean(),
    PolicyBank.find({ deletedAt: null }).select('_id bankName').lean(),
    Company.find({ _id: { $in: activeRegistrations.map((registration) => registration.companyId) }, deletedAt: null })
      .select('_id name').lean(),
    lead ? Policy.find({ loanTypeId: loanType._id, deletedAt: null }).select('bankId details').lean() : [],
  ]);
  const bankById = new Map(banks.map((bank) => [String(bank._id), bank]));
  const companyById = new Map(companies.map((company) => [String(company._id), company]));
  const normalizePolicyBankName = (value, code = '') => normalizeLoanType(String(value || '')
    .replace(code ? new RegExp(code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig') : /$^/, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(private limited|pvt\.?\s*ltd\.?|limited|ltd\.?)\b/gi, ' '));
  const policyBankFor = (registration) => {
    const bank = bankById.get(String(registration.bankId));
    const names = [registration.bankName, bank?.bankName]
      .map(normalizePolicyBankName)
      .filter(Boolean);
    const exact = policyBanks.find((policyBank) => names.includes(normalizePolicyBankName(policyBank.bankName, policyBank.code)));
    if (exact) return exact;
    return policyBanks.find((policyBank) => names.some((name) => (
      matchCompanyName(name, [{ companyName: policyBank.bankName, category: '' }], 0.8)
    )));
  };
  const policyCategoriesByBank = new Map();
  policies.forEach((policy) => {
    const key = String(policy.bankId);
    const categories = policyCategoriesByBank.get(key) || [];
    categories.push(...(Array.isArray(policy.details?.companyCategories) ? policy.details.companyCategories : []));
    policyCategoriesByBank.set(key, categories);
  });
  const companyName = lead?.formData?.companyName || lead?.formData?.employerName || '';
  const companyMatchByPolicyBank = new Map();
  if (lead && companyName) {
    policyBanks.forEach((policyBank) => {
      const match = matchCompanyName(companyName, policyCategoriesByBank.get(String(policyBank._id)) || []);
      if (match) companyMatchByPolicyBank.set(String(policyBank._id), {
        companyName: match.companyName,
        category: match.category,
        similarity: Math.round(match.score * 100),
      });
    });
  }
  const hasLoanPolicy = (registration) => (registration.loanPolicies || []).some((policy) => (
    policy.active !== false && normalizeLoanType(policy.loanType) === normalizeLoanType(loanType.name)
  ));
  const scores = lead
    ? await eligibleBanks(applicantForScoring(lead), documentCategoriesForScoring(lead.documents || []))
    : [];
  const eligibleByUnderwriting = bankPolicyEligibility(
    activeRegistrations.filter(hasLoanPolicy),
    scores,
  );
  const scoreByRegistration = new Map(scores.map((score) => [String(score.registrationId), score]));
  const registrationByPolicyBank = new Map();
  activeRegistrations.forEach((registration) => {
    const policyBank = policyBankFor(registration);
    if (policyBank && !registrationByPolicyBank.has(String(policyBank._id))) {
      registrationByPolicyBank.set(String(policyBank._id), registration);
    }
  });
  const underwrittenPolicyBankIds = eligibleByUnderwriting
    .map(({ registration }) => policyBankFor(registration)?._id)
    .filter(Boolean)
    .map(String);
  const candidatePolicyBankIds = lead
    ? new Set([...companyMatchByPolicyBank.keys(), ...underwrittenPolicyBankIds])
    : new Set(underwrittenPolicyBankIds);
  const smRegistrations = candidatePolicyBankIds.size
    ? await SMRegistration.find({
      policyBankId: { $in: [...candidatePolicyBankIds] },
      loanTypeId: loanType._id,
      deletedAt: null,
      status: 'active',
    }).populate('policyBankId', 'bankName').sort({ updatedAt: -1 }).lean()
    : [];
  const smByPolicyBank = new Map();
  smRegistrations.forEach((registration) => {
    const key = String(registration.policyBankId?._id || registration.policyBankId);
    const items = smByPolicyBank.get(key) || [];
    items.push(registration);
    smByPolicyBank.set(key, items);
  });

  const options = await Promise.all([...candidatePolicyBankIds].map(async (policyBankId) => {
    const policyBank = policyBanks.find((item) => String(item._id) === policyBankId);
    if (!policyBank) return null;
    const registration = registrationByPolicyBank.get(policyBankId);
    const bank = registration ? bankById.get(String(registration.bankId)) : null;
    const eligibility = registration ? scoreByRegistration.get(String(registration._id)) || null : null;
    const team = bank ? await bankTeam(bank._id, bank.companyId) : [];
    return {
      policyBankId,
      bankId: bank ? String(bank._id) : '',
      bankRegistrationId: registration ? String(registration._id) : '',
      bankName: policyBank.bankName,
      companyName: registration ? companyById.get(String(registration.companyId))?.name || '' : '',
      eligibility: eligibility ? {
        score: eligibility.score,
        status: eligibility.status,
        matchedCriteria: eligibility.matchedCriteria,
        totalCriteria: eligibility.totalCriteria,
        reasons: eligibility.reasons,
        reviewItems: eligibility.reviewItems,
      } : companyMatchByPolicyBank.has(policyBankId) ? {
        score: 0,
        status: 'review',
        matchedCriteria: 0,
        totalCriteria: 0,
        reasons: [],
        reviewItems: ['Company name matches the selected bank policy; manual underwriting review is required'],
      } : null,
      companyMatch: companyMatchByPolicyBank.get(policyBankId) || null,
      smRegistrations: (smByPolicyBank.get(policyBankId) || []).map((item) => ({
        _id: String(item._id),
        managers: (item.managers || []).map((manager) => ({
          _id: String(manager._id),
          fullName: manager.fullName,
          role: manager.role,
          customRole: manager.customRole || '',
          email: manager.email || '',
        })),
      })),
      employees: team.filter((person) => person.staffType === 'employee').map((person) => ({
        userId: String(person.userId),
        name: person.name,
        designation: person.designation,
      })),
    };
  }));
  return options.filter(Boolean);
};

exports.buildApplications = async (lead, assignments) => {
  if (!Array.isArray(assignments) || assignments.length < 1 || assignments.length > 20) {
    throw new ApiError(422, 'Select between 1 and 20 banks');
  }
  const bankIds = assignments.map((item) => String(item.policyBankId || ''));
  if (new Set(bankIds).size !== bankIds.length) throw new ApiError(422, 'Select each bank only once');
  const options = await exports.assignmentOptions(lead);
  const scoreResults = await eligibleBanks(
    applicantForScoring(lead),
    documentCategoriesForScoring(lead.documents || []),
  );
  const applications = [];
  for (const assignment of assignments) {
    const option = options.find((item) => item.policyBankId === String(assignment.policyBankId)
      && (!assignment.bankRegistrationId || item.bankRegistrationId === String(assignment.bankRegistrationId)));
    if (!option) throw new ApiError(422, 'One or more selected banks are no longer available for this loan type');
    const smRegistration = option.smRegistrations.find((item) => item._id === String(assignment.smRegistrationId));
    if (!smRegistration) throw new ApiError(422, `Select a valid SM registration for ${option.bankName}`);
    const managerIds = [...new Set((assignment.managerIds || []).map(String))];
    if (!managerIds.length || managerIds.some((id) => !smRegistration.managers.some((manager) => manager._id === id))) {
      throw new ApiError(422, `Select at least one valid manager for ${option.bankName}`);
    }
    const employeeIds = [...new Set((assignment.employeeUserIds || []).map(String))];
    if (employeeIds.some((id) => !option.employees.some((employee) => employee.userId === id))) {
      throw new ApiError(422, `One or more employees selected for ${option.bankName} are no longer active`);
    }
    const score = scoreResults.find((item) => (
      String(item.bankId) === option.bankId
      && String(item.registrationId) === option.bankRegistrationId
    ));
    const eligibility = score || (option.companyMatch ? {
      status: 'review',
      score: 0,
      matchedCriteria: 0,
      totalCriteria: 0,
      reasons: [],
      reviewItems: ['Company name matches the selected bank policy; manual underwriting review is required'],
      checks: [],
    } : null);
    if (!eligibility) throw new ApiError(422, `No active underwriting policy is configured for ${option.bankName}`);
    const bank = option.bankId ? await Bank.findById(option.bankId).select('userId').lean() : null;
    if (option.bankId && !bank) throw new ApiError(422, `Bank ${option.bankName} is no longer available`);
    const selectedManagers = smRegistration.managers.filter((manager) => managerIds.includes(manager._id));
    const team = bank ? await bankTeam(option.bankId, bank.companyId) : [];
    const managerEmails = new Set(selectedManagers.map((manager) => (manager.email || '').toLowerCase()).filter(Boolean));
    let managerUserIds = team.filter((person) => person.staffType === 'salesManager'
      && managerEmails.has((person.email || '').toLowerCase())).map((person) => String(person.userId));
    if (!bank && managerEmails.size) {
      const accounts = await SalesManager.find({
        email: { $in: [...managerEmails] },
        status: 'active',
        deletedAt: null,
        userId: { $ne: null },
      }).select('userId').lean();
      const activeUsers = await User.find({
        _id: { $in: accounts.map((account) => account.userId) },
        status: 'active',
        deletedAt: null,
      }).select('_id').lean();
      managerUserIds = activeUsers.map((user) => String(user._id));
    }
    applications.push({
      bankId: option.bankId || null,
      bankRegistrationId: option.bankRegistrationId || null,
      policyBankId: option.policyBankId,
      bankName: option.bankName,
      smRegistrationId: smRegistration._id,
      smName: option.bankName,
      managers: selectedManagers.map((manager) => ({
        managerId: manager._id,
        fullName: manager.fullName,
        role: manager.role === 'Other' ? manager.customRole || 'Other' : manager.role,
      })),
      employees: option.employees.filter((employee) => employeeIds.includes(employee.userId)).map((employee) => ({
        userId: employee.userId,
        name: employee.name,
        designation: employee.designation,
        staffType: 'employee',
      })),
      reviewerUserIds: [...new Set([
        ...(bank?.userId ? [String(bank.userId)] : []),
        ...employeeIds,
        ...managerUserIds,
      ])],
      eligibility: { ...eligibility, companyMatch: option.companyMatch },
      reviewStatus: 'pending_review',
      applicationStatus: 'not_applied',
    });
  }
  return applications;
};

exports.findLead = async (id) => {
  const lead = await PanelLead.findOne({ _id: id, deletedAt: null });
  if (!lead) throw new ApiError(404, 'Lead not found');
  return lead;
};

exports.findApplication = (lead, applicationId) => {
  const application = lead.bankApplications.id(applicationId);
  if (!application) throw new ApiError(404, 'Bank application not found');
  return application;
};

exports.canReview = (req, application) => req.user.role === 'boss'
  || (application.reviewerUserIds || []).some((id) => String(id) === String(req.user._id));

exports.maskedReviewLead = (lead, application) => {
  const formData = lead.formData || {};
  const fullAccess = !!application.appliedAt;
  const maskPhone = (value) => {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.length >= 4 ? `${digits.slice(0, 2)}${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-2)}` : 'Hidden';
  };
  const safeEligibility = application.eligibility ? {
    status: application.eligibility.status,
    score: application.eligibility.score,
    matchedCriteria: application.eligibility.matchedCriteria,
    totalCriteria: application.eligibility.totalCriteria,
    reasons: application.eligibility.reasons,
    reviewItems: application.eligibility.reviewItems,
    checks: (application.eligibility.checks || []).map(({ name, requirement, status, message }) => ({ name, requirement, status, message })),
  } : null;
  return {
    _id: String(lead._id),
    leadNo: lead.leadNo || '',
    loanType: lead.loanType,
    name: fullAccess ? lead.name : 'Applicant',
    mobile: fullAccess ? lead.mobile : maskPhone(lead.mobile),
    formData: fullAccess ? lead.formData : {
      requestedLoanAmount: formData.requestedLoanAmount,
      requestedTenureMonths: formData.requestedTenureMonths,
    },
    documents: fullAccess ? lead.documents.map(({ _id, key, label, originalName }) => ({
      _id: String(_id), key, label, originalName,
      url: `/api/panel-leads/${lead._id}/documents/${_id}`,
    })) : [],
    application: {
      ...publicApplication(application),
      reviewerUserIds: undefined,
      eligibility: safeEligibility,
    },
    fullAccess,
  };
};
