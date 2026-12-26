import { Router } from 'express';
import { requireAuth, requireAdminMfa, requireRoles } from '../middleware/require-auth.js';
import { LedgerTransaction } from '../models/LedgerTransaction.js';
import { LedgerEntry } from '../models/LedgerEntry.js';

const router = Router();
router.use(requireAuth, requireRoles('FOUNDER', 'ADMINISTRATOR'), requireAdminMfa);
router.get('/transactions', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 200);
  const transactions = await LedgerTransaction.find().sort({ postedAt: -1 }).limit(limit).lean();
  res.json({ transactions });
});
router.get('/entries', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const entries = await LedgerEntry.find().sort({ sequence: -1 }).limit(limit).populate('ledgerTransactionId', 'reference type status amountMinor debitMinor creditMinor currency postedAt').lean();
  res.json({ entries });
});
export default router;