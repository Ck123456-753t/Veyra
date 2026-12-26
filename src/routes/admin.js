import { Router } from 'express';
import { requireAuth, requireRoles, requireAdminMfa } from '../middleware/require-auth.js';
import { User } from '../models/User.js';
import { Merchant } from '../models/Merchant.js';
import { Payment } from '../models/Payment.js';
import { Wallet } from '../models/Wallet.js';
import { Deposit } from '../models/Deposit.js';
import { Withdrawal } from '../models/Withdrawal.js';
import { Reconciliation } from '../models/Reconciliation.js';
import { AuditLog } from '../models/AuditLog.js';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { Account } from '../models/Account.js';
import { Session } from '../models/Session.js';
import { RiskEvent } from '../models/RiskEvent.js';
import { runWalletReconciliation } from '../services/reconciliation-service.js';
import { initiateApprovedWithdrawal, reviewWithdrawal } from '../services/withdrawal-service.js';
import { env } from '../config/env.js';
import { ensureMerchantPaymentNumber } from '../services/merchant-number-service.js';

const router = Router();
router.use(requireAuth, requireRoles('FOUNDER', 'ADMINISTRATOR'), requireAdminMfa);

router.get('/dashboard', async (_req, res) => {
  const [customers, merchants, verifiedMerchants, paymentVolume, liabilities] = await Promise.all([
    User.countDocuments({ role: 'CUSTOMER' }),
    User.countDocuments({ role: 'MERCHANT' }),
    Merchant.countDocuments({ verificationStatus: 'APPROVED', isLive: true }),
    Payment.aggregate([{ $match: { status: 'SUCCEEDED' } }, { $group: { _id: '$currency', amountMinor: { $sum: '$amountMinor' }, count: { $sum: 1 } } }]),
    Wallet.aggregate([{ $group: { _id: '$currency', availableMinor: { $sum: '$availableMinor' }, reservedMinor: { $sum: '$reservedMinor' }, pendingMinor: { $sum: '$pendingMinor' } } }])
  ]);
  res.json({ customers, merchants, verifiedMerchants, paymentVolume, liabilities });
});

router.get('/customers', async (_req, res) => res.json({ customers: await User.find({ role: 'CUSTOMER' }).select('-passwordHash').sort({ createdAt: -1 }).limit(100) }));
router.patch('/customers/:id/status', validate(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(3).max(500) })), async (req, res) => {
  const customer = await User.findOne({ _id: req.params.id, role: 'CUSTOMER' });
  if (!customer) return res.status(404).json({ error: { code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found' } });
  customer.status = req.body.status;
  customer.restrictionReason = req.body.status === 'SUSPENDED' ? req.body.reason : undefined;
  customer.restrictedAt = req.body.status === 'SUSPENDED' ? new Date() : undefined;
  customer.restrictedBy = req.body.status === 'SUSPENDED' ? req.user._id : undefined;
  await customer.save();
  if (req.body.status === 'SUSPENDED') await Session.updateMany({ userId: customer._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await AuditLog.create({ actorUserId: req.user._id, action: `CUSTOMER_${req.body.status}`, targetType: 'User', targetId: customer._id, metadata: { reason: req.body.reason } });
  res.json({ customer: { id: customer._id, status: customer.status, restrictionReason: customer.restrictionReason } });
});
router.get('/merchants', async (_req, res) => res.json({ merchants: await Merchant.find().sort({ createdAt: -1 }).limit(100) }));
router.patch('/merchants/:id/verification', validate(z.object({ status: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED']), reason: z.string().trim().max(500).optional() })), async (req, res) => {
  const merchant = await Merchant.findById(req.params.id);
  if (!merchant) return res.status(404).json({ error: { code: 'MERCHANT_NOT_FOUND', message: 'Merchant not found' } });
  if (req.body.status === 'APPROVED') {
    await ensureMerchantPaymentNumber(merchant);
  }
  merchant.verificationStatus = req.body.status;
  merchant.isLive = req.body.status === 'APPROVED';
  await merchant.save();
  await AuditLog.create({ actorUserId: req.user._id, action: `MERCHANT_${req.body.status}`, targetType: 'Merchant', targetId: merchant._id, metadata: { reason: req.body.reason || null } });
  res.json({ merchant });
});
router.patch('/merchants/:id/status', validate(z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(3).max(500) })), async (req, res) => {
  const merchant = await Merchant.findById(req.params.id);
  if (!merchant) return res.status(404).json({ error: { code: 'MERCHANT_NOT_FOUND', message: 'Merchant not found' } });
  const account = await Account.findById(merchant.accountId);
  if (!account) return res.status(404).json({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'Merchant account not found' } });
  if (req.body.status === 'ACTIVE' && merchant.verificationStatus === 'APPROVED') {
    await ensureMerchantPaymentNumber(merchant);
  }
  account.status = req.body.status;
  merchant.isLive = req.body.status === 'ACTIVE' && merchant.verificationStatus === 'APPROVED';
  await account.save();
  await merchant.save();
  if (req.body.status === 'SUSPENDED') await Session.updateMany({ userId: account.userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await AuditLog.create({ actorUserId: req.user._id, action: `MERCHANT_${req.body.status}`, targetType: 'Merchant', targetId: merchant._id, metadata: { reason: req.body.reason } });
  res.json({ merchant, account });
});
router.get('/transactions', async (_req, res) => res.json({ payments: await Payment.find().sort({ createdAt: -1 }).limit(100) }));
router.get('/deposits', async (_req, res) => res.json({ deposits: await Deposit.find().sort({ createdAt: -1 }).limit(100) }));
router.get('/withdrawals', async (_req, res) => res.json({ withdrawals: await Withdrawal.find().sort({ createdAt: -1 }).limit(100) }));
router.patch('/withdrawals/:id/review', validate(z.object({ status: z.enum(['APPROVED', 'REJECTED', 'FAILED']), reason: z.string().trim().min(3).max(500).optional() })), async (req, res) => {
  const withdrawal = await reviewWithdrawal({ withdrawalId: req.params.id, actorUserId: req.user._id, status: req.body.status, reason: req.body.reason });
  res.json({ withdrawal, providerStatus: env.payoutEnabled ? 'ENABLED' : 'DISABLED' });
});
router.post('/withdrawals/:id/initiate', async (req, res) => res.status(202).json({ withdrawal: await initiateApprovedWithdrawal({ withdrawalId: req.params.id, actorUserId: req.user._id }), providerStatus: 'PROCESSING' }));
router.get('/risk-events', async (_req, res) => res.json({ riskEvents: await RiskEvent.find().sort({ createdAt: -1 }).limit(200) }));
router.patch('/risk-events/:id/status', validate(z.object({ status: z.enum(['REVIEWING', 'DISMISSED', 'ESCALATED', 'RESOLVED']), reason: z.string().trim().min(3).max(500).optional() })), async (req, res) => {
  const riskEvent = await RiskEvent.findById(req.params.id);
  if (!riskEvent) return res.status(404).json({ error: { code: 'RISK_EVENT_NOT_FOUND', message: 'Risk event not found' } });
  riskEvent.status = req.body.status;
  riskEvent.reviewedBy = req.user._id;
  riskEvent.reviewedAt = new Date();
  riskEvent.details = { ...(riskEvent.details || {}), reviewReason: req.body.reason || null };
  await riskEvent.save();
  await AuditLog.create({ actorUserId: req.user._id, action: `RISK_EVENT_${req.body.status}`, targetType: 'RiskEvent', targetId: riskEvent._id, metadata: { reason: req.body.reason || null } });
  res.json({ riskEvent });
});
router.get('/reconciliation', async (_req, res) => res.json({ reconciliations: await Reconciliation.find().sort({ runDate: -1 }).limit(100) }));
router.post('/reconciliation/run', validate(z.object({ provider: z.string().trim().min(2).max(80).default('INTERNAL_LEDGER'), runDate: z.string().datetime().optional() })), async (req, res) => {
  const result = await runWalletReconciliation({ provider: req.body.provider, runDate: req.body.runDate ? new Date(req.body.runDate) : new Date() });
  res.status(201).json(result);
});
router.get('/audit-logs', async (_req, res) => res.json({ auditLogs: await AuditLog.find().sort({ createdAt: -1 }).limit(100) }));

export default router;
