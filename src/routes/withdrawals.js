import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/require-auth.js';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { env } from '../config/env.js';
import { getMerchantWithdrawal, initiateApprovedWithdrawal, listMerchantWithdrawals, requestWithdrawal } from '../services/withdrawal-service.js';

const router = Router();
router.use(requireAuth, requireRoles('MERCHANT'));
router.post('/', validate(z.object({ amount: z.string(), destinationId: z.string().min(12) })), async (req, res) => {
  const result = await requestWithdrawal({ userId: req.user._id, amount: req.body.amount, destinationId: req.body.destinationId, idempotencyKey: req.get('Idempotency-Key'), ipAddress: req.ip });
  res.status(result.idempotent ? 200 : 201).json({ withdrawal: result.withdrawal, idempotent: result.idempotent, providerStatus: env.payoutEnabled ? 'ENABLED' : 'DISABLED' });
});
router.get('/', async (req, res) => res.json({ withdrawals: await listMerchantWithdrawals(req.user._id), providerStatus: env.payoutEnabled ? 'ENABLED' : 'DISABLED' }));
router.get('/:id', async (req, res) => res.json({ withdrawal: await getMerchantWithdrawal({ userId: req.user._id, withdrawalId: req.params.id }), providerStatus: env.payoutEnabled ? 'ENABLED' : 'DISABLED' }));
export default router;