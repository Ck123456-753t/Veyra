import { Router } from 'express';
import { z } from 'zod';
import { Merchant } from '../models/Merchant.js';
import { Account } from '../models/Account.js';
import { requireAuth } from '../middleware/require-auth.js';
import { validate } from '../middleware/validate.js';
import { ensureMerchantPaymentNumber } from '../services/merchant-number-service.js';

const router = Router();
router.get('/profile', requireAuth, async (req, res) => {
  if (req.user.role !== 'MERCHANT') return res.status(403).json({ error: { code: 'MERCHANT_ONLY', message: 'Merchant access required' } });
  const account = await Account.findOne({ userId: req.user._id, kind: 'MERCHANT' });
  const merchant = account ? await Merchant.findOne({ accountId: account._id }) : null;
  if (!merchant) return res.status(404).json({ error: { code: 'MERCHANT_PROFILE_NOT_FOUND', message: 'Merchant profile not found' } });
  res.json({ merchant, account });
});
router.get('/', async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const query = { isLive: true, verificationStatus: 'APPROVED' };
  if (search) query.$text = { $search: search };
  const merchants = await Merchant.find(query).select('businessName tradingName category description verificationStatus accountId').limit(50).lean();
  res.json({ merchants });
});

router.get('/:id', async (req, res) => {
  const merchant = await Merchant.findOne({ _id: req.params.id, isLive: true, verificationStatus: 'APPROVED' }).lean();
  if (!merchant) return res.status(404).json({ error: { code: 'MERCHANT_NOT_FOUND', message: 'Merchant not found' } });
  const account = await Account.findById(merchant.accountId).select('reference currency').lean();
  res.json({ merchant: { ...merchant, accountReference: account?.reference, currency: account?.currency } });
});

router.post('/register', requireAuth, validate(z.object({ businessName: z.string().trim().min(2).max(160), tradingName: z.string().trim().max(160).optional(), category: z.string().trim().min(2).max(80), description: z.string().trim().max(500).optional() })), async (req, res) => {
  if (req.user.role !== 'MERCHANT') return res.status(403).json({ error: { code: 'MERCHANT_ONLY', message: 'Only merchant accounts may update merchant registration' } });
  const account = await Account.findOne({ userId: req.user._id, kind: 'MERCHANT' });
  if (!account) return res.status(404).json({ error: { code: 'MERCHANT_ACCOUNT_NOT_FOUND', message: 'Merchant account not found' } });
  const merchant = await Merchant.findOneAndUpdate(
    { accountId: account._id },
    { $set: { ...req.body, verificationStatus: 'SUBMITTED', isLive: false }, $setOnInsert: { accountId: account._id } },
    { new: true, upsert: true, runValidators: true }
  );
  await ensureMerchantPaymentNumber(merchant);
  res.status(201).json({ merchant });
});

export default router;