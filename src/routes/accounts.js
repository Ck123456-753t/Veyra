import { Router } from 'express';
import { requireAuth } from '../middleware/require-auth.js';
import { Account } from '../models/Account.js';

const router = Router();
router.use(requireAuth);
router.get('/', async (req, res) => {
  const accounts = await Account.find({ userId: req.user._id }).select('reference kind status currency createdAt').sort({ createdAt: 1 });
  res.json({ accounts });
});
router.get('/:id', async (req, res) => {
  const account = await Account.findOne({ _id: req.params.id, userId: req.user._id }).select('reference kind status currency createdAt');
  if (!account) return res.status(404).json({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'Account not found' } });
  res.json({ account });
});
export default router;