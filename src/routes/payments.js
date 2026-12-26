import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireAdminMfa, requireRoles } from '../middleware/require-auth.js';
import { validate } from '../middleware/validate.js';
import { parseMinorAmount } from '../utils/money.js';
import { createInternalPayment, getPaymentAuthorization, reversePayment } from '../services/payment-service.js';
import { Payment } from '../models/Payment.js';
import { Account } from '../models/Account.js';
import { Merchant } from '../models/Merchant.js';
import { verifyTransactionPin } from '../services/security-service.js';

const router = Router();
router.use(requireAuth);
const paymentSchema = z.object({ paymentNumber: z.string().regex(/^\d{6}$/), amount: z.string(), pin: z.string().regex(/^\d{6}$/) });

router.post('/', validate(paymentSchema), async (req, res) => {
  if (req.user.role !== 'CUSTOMER') return res.status(403).json({ error: { code: 'CUSTOMER_ONLY', message: 'Only customers can make merchant payments' } });
  await verifyTransactionPin({ userId: req.user._id, pin: req.body.pin, action: 'PAYMENT_AUTHORIZED' });
  const amountMinor = parseMinorAmount(req.body.amount, 'KES');

  const merchant = await Merchant.findOne({
    paymentNumber: req.body.paymentNumber,
    verificationStatus: 'APPROVED',
    isLive: true
  });

  if (!merchant) {
    return res.status(404).json({
      error: {
        code: 'MERCHANT_NOT_FOUND',
        message: 'This merchant payment number is invalid or unavailable'
      }
    });
  }

  const result = await createInternalPayment({
    userId: req.user._id,
    merchantId: merchant._id,
    amountMinor,
    idempotencyKey: req.get('Idempotency-Key')
  });
  res.status(result.idempotent ? 200 : 201).json({ payment: result.payment, idempotent: result.idempotent });
});

router.post('/:id/authorize', requireRoles('CUSTOMER'), async (req, res) => {
  const result = await getPaymentAuthorization({ paymentId: req.params.id, userId: req.user._id });
  res.status(200).json({ payment: result.payment, authorized: true, idempotent: result.idempotent });
});

router.get('/', async (req, res) => {
  const account = await Account.findOne({ userId: req.user._id, kind: req.user.role === 'MERCHANT' ? 'MERCHANT' : 'CUSTOMER' });
  const field = req.user.role === 'MERCHANT' ? 'merchantAccountId' : 'customerAccountId';
  const payments = account ? await Payment.find({ [field]: account._id }).sort({ createdAt: -1 }).limit(100) : [];
  res.json({ payments });
});

router.get('/:id', async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) return res.status(404).json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' } });
  const account = await Account.findOne({ userId: req.user._id });
  if (!account || (!payment.customerAccountId.equals(account._id) && !payment.merchantAccountId.equals(account._id))) return res.status(404).json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' } });
  res.json({ payment });
});

router.post('/:id/reverse', requireRoles('FOUNDER', 'ADMINISTRATOR'), requireAdminMfa, validate(z.object({ reason: z.string().trim().min(3).max(500).default('Administrative reversal') })), async (req, res) => {
  const result = await reversePayment({ paymentId: req.params.id, actorUserId: req.user._id, reason: req.body.reason });
  res.json({ reversal: result });
});

export default router;