import { Router } from 'express';
import { requireAuth } from '../middleware/require-auth.js';
import { getWalletForUser } from '../services/account-service.js';
import { getWalletStatement, getWalletLedgerBalance } from '../services/wallet-engine.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  const kind = req.user.role === 'MERCHANT' ? 'MERCHANT' : 'CUSTOMER';
  const result = await getWalletForUser(req.user._id, kind);
  if (!result) return res.status(404).json({ error: { code: 'WALLET_NOT_FOUND', message: 'Wallet not found' } });
  res.json({ account: result.account, wallet: result.wallet });
});

router.get('/statement', async (req, res) => {
  const kind = req.user.role === 'MERCHANT' ? 'MERCHANT' : 'CUSTOMER';
  const result = await getWalletForUser(req.user._id, kind);
  if (!result) return res.status(404).json({ error: { code: 'WALLET_NOT_FOUND', message: 'Wallet not found' } });
  const entries = await getWalletStatement(result.wallet._id, { limit: req.query.limit, before: req.query.before });
  const ledgerBalanceMinor = await getWalletLedgerBalance(result.wallet._id);
  const projectedTotalMinor = result.wallet.availableMinor + result.wallet.reservedMinor + result.wallet.pendingMinor;
  res.json({ account: result.account, wallet: result.wallet, ledgerBalanceMinor, projectedTotalMinor, projectionMatchesLedger: ledgerBalanceMinor === projectedTotalMinor, entries });
});

export default router;