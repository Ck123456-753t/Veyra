import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/require-auth.js';
import { validate } from '../middleware/validate.js';
import { parseMinorAmount } from '../utils/money.js';
import { initiateDeposit } from '../integrations/mpesa.js';
import { Account } from '../models/Account.js';
import { Deposit } from '../models/Deposit.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';

const router = Router();
router.use(requireAuth);
router.post('/', validate(z.object({ amount: z.string() })), async (req, res) => {
  const amountMinor = parseMinorAmount(req.body.amount, 'KES');
  const account = await Account.findOne({ userId: req.user._id, kind: 'CUSTOMER', status: 'ACTIVE' });
  const user = await User.findById(req.user._id).select('phone');
  if (!account || !user) return res.status(403).json({ error: { code: 'CUSTOMER_ACCOUNT_UNAVAILABLE', message: 'Your customer wallet is unavailable' } });
  const result = await initiateDeposit({ userId: req.user._id, accountId: account._id, phone: user.phone, amountMinor, idempotencyKey: req.get('Idempotency-Key'), ipAddress: req.ip });
  res.status(result.idempotent ? 200 : 202).json({ deposit: result.deposit, idempotent: result.idempotent, providerStatus: 'PROCESSING' });
});
router.get('/', async (req, res) => res.json({ deposits: await Deposit.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(100), providerStatus: env.mpesaEnabled ? 'ENABLED' : 'DISABLED' }));
router.get('/:id', async (req, res) => { const deposit = await Deposit.findOne({ _id: req.params.id, userId: req.user._id }); if (!deposit) return res.status(404).json({ error: { code: 'DEPOSIT_NOT_FOUND', message: 'Deposit not found' } }); res.json({ deposit, providerStatus: env.mpesaEnabled ? 'ENABLED' : 'DISABLED' }); });
export default router;