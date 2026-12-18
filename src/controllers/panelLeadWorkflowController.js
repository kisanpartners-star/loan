const fs = require('fs');
const path = require('path');
const PanelLead = require('../models/PanelLead');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const paginate = require('../utils/pagination');
const escapeRegex = require('../utils/escapeRegex');
const workflow = require('../services/panelLeadWorkflow');
const updatePanelLeadStatus = require('../utils/panelLeadStatus');
const { audit } = require('../utils/audit');

const uploadDir = (id) => path.join(__dirname, '..', '..', 'private-uploads', 'panel-leads', String(id));
const ownerQuery = (req, id) => ({
  _id: id,
  companyId: req.user.companyId,
  userId: req.user._id,
  role: 'dsa',
  deletedAt: null,
});

const leadAndApplication = async (leadId, applicationId) => {
  const lead = await workflow.findLead(leadId);
  if (lead.status !== 'submitted') throw new ApiError(404, 'Submitted lead not found');
  return { lead, application: workflow.findApplication(lead, applicationId) };
};

const requireParticipant = (req, lead, application) => {
  const isOwner = req.user.role === 'dsa'
    && String(lead.userId) === String(req.user._id)
    && String(lead.companyId) === String(req.user.companyId);
  if (!isOwner && !workflow.canReview(req, application)) throw new ApiError(404, 'Lead not found');
};

const makeMessage = (req) => ({
  senderId: req.user._id,
  senderName: req.user.name || '',
  senderRole: req.user.role,
  text: req.body.text,
  createdAt: new Date(),
});

exports.reviewList = asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query, ['createdAt', 'name', 'loanType', 'leadNo'], 'submittedAt');
  const query = {
    status: 'submitted',
    deletedAt: null,
    'bankApplications.reviewerUserIds': req.user._id,
  };
  if (req.query.search) {
    const search = new RegExp(escapeRegex(req.query.search), 'i');
    query.$or = [{ leadNo: search }, { loanType: search }];
  }
  const [leads, total] = await Promise.all([
    PanelLead.find(query).sort({ submittedAt: -1 }).skip(skip).limit(limit).lean(),
    PanelLead.countDocuments(query),
  ]);
  const items = [];
  leads.forEach((lead) => {
    (lead.bankApplications || []).filter((application) => workflow.canReview(req, application))
      .forEach((application) => items.push(workflow.maskedReviewLead(lead, application)));
  });
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) || 1 } });
});

exports.updateStatus = asyncHandler(async (req, res) => {
  const { lead, application } = await leadAndApplication(req.params.leadId, req.params.applicationId);
  requireParticipant(req, lead, application);
  const { action, note } = req.body;
  updatePanelLeadStatus(application, action, note);
  application.history.push({
    status: action,
    note: note || '',
    actorId: req.user._id,
    actorName: req.user.name || '',
    actorRole: req.user.role,
  });
  await lead.save();
  await audit(req, {
    action: 'STATUS_CHANGE',
    entity: 'panelLeadBankApplication',
    entityId: application._id,
    meta: { leadNo: lead.leadNo, bankName: application.bankName, status: action },
  });
  res.json({ success: true, data: workflow.maskedReviewLead(lead, application) });
});

exports.sendMessage = asyncHandler(async (req, res) => {
  const { lead, application } = await leadAndApplication(req.params.leadId, req.params.applicationId);
  requireParticipant(req, lead, application);
  application.messages.push(makeMessage(req));
  await lead.save();
  res.status(201).json({ success: true, data: workflow.publicApplication(application).messages });
});

exports.apply = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne(ownerQuery(req, req.params.id));
  if (!lead || lead.status !== 'submitted') throw new ApiError(404, 'Submitted lead not found');
  const application = workflow.findApplication(lead, req.params.applicationId);
  if (application.reviewStatus !== 'eligible') throw new ApiError(409, 'Apply only after the bank is marked eligible');
  if (application.appliedAt) throw new ApiError(409, 'You have already applied to this bank');
  application.appliedAt = new Date();
  application.applicationStatus = 'applied';
  application.history.push({
    status: 'applied',
    note: '',
    actorId: req.user._id,
    actorName: req.user.name || '',
    actorRole: req.user.role,
  });
  await lead.save();
  await audit(req, {
    action: 'APPLY',
    entity: 'panelLeadBankApplication',
    entityId: application._id,
    meta: { leadNo: lead.leadNo, bankName: application.bankName },
  });
  res.json({ success: true, data: workflow.publicApplication(application) });
});

exports.bossList = asyncHandler(async (req, res) => {
  const { page, limit, skip } = paginate(req.query, ['createdAt', 'name', 'loanType', 'leadNo'], 'submittedAt');
  const query = { status: { $in: ['draft', 'submitted'] }, role: 'dsa', deletedAt: null };
  if (['draft', 'submitted'].includes(req.query.status)) query.status = req.query.status;
  if (req.query.search) {
    const search = new RegExp(escapeRegex(req.query.search), 'i');
    query.$or = [{ leadNo: search }, { name: search }, { mobile: search }, { loanType: search }];
  }
  const [leads, total] = await Promise.all([
    PanelLead.find(query).sort({ submittedAt: -1 }).skip(skip).limit(limit).lean(),
    PanelLead.countDocuments(query),
  ]);
  const items = leads.map((lead) => ({
    ...lead,
    documents: (lead.documents || []).map(({ storageName, ...document }) => ({
      ...document,
      url: `/api/boss/dsa-leads/${lead._id}/documents/${document._id}`,
    })),
    bankApplications: (lead.bankApplications || []).map((application) => workflow.publicApplication(application)),
  }));
  res.json({ success: true, data: { items, total, page, limit, pages: Math.ceil(total / limit) || 1 } });
});

exports.bossGet = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne({ _id: req.params.id, status: { $in: ['draft', 'submitted'] }, role: 'dsa', deletedAt: null }).lean();
  if (!lead) throw new ApiError(404, 'Lead not found');
  res.json({
    success: true,
    data: {
      ...lead,
      documents: (lead.documents || []).map(({ storageName, ...document }) => ({
        ...document,
        url: `/api/boss/dsa-leads/${lead._id}/documents/${document._id}`,
      })),
      bankApplications: (lead.bankApplications || []).map((application) => workflow.publicApplication(application)),
    },
  });
});

exports.bossDownloadDocument = asyncHandler(async (req, res) => {
  const lead = await PanelLead.findOne({ _id: req.params.id, status: { $in: ['draft', 'submitted'] }, role: 'dsa', deletedAt: null });
  if (!lead) throw new ApiError(404, 'Lead not found');
  const document = lead.documents.id(req.params.documentId);
  if (!document) throw new ApiError(404, 'Document not found');
  const filePath = path.join(uploadDir(lead._id), path.basename(document.storageName));
  if (!fs.existsSync(filePath)) throw new ApiError(404, 'Document file not found');
  res.download(filePath, document.originalName);
});
