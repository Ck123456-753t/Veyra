import { Wallet } from '../models/Wallet.js';
import { LedgerEntry } from '../models/LedgerEntry.js';
import { LedgerTransaction } from '../models/LedgerTransaction.js';
import { Reconciliation } from '../models/Reconciliation.js';
import { AppError } from '../utils/errors.js';

function dayStart(value = new Date()) {
  const date = new Date(value);
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

export async function runWalletReconciliation({ provider = 'INTERNAL_LEDGER', runDate = new Date() } = {}) {
  const normalizedDate = dayStart(runDate);
  const wallets = await Wallet.find().select('_id currency availableMinor reservedMinor pendingMinor status').lean();
  const balances = await LedgerEntry.aggregate([
    { $group: { _id: '$walletId', debits: { $sum: { $cond: [{ $eq: ['$side', 'DEBIT'] }, '$amountMinor', 0] } }, credits: { $sum: { $cond: [{ $eq: ['$side', 'CREDIT'] }, '$amountMinor', 0] } }, entries: { $sum: 1 } } }
  ]);
  const balanceByWallet = new Map(balances.map((row) => [String(row._id), row]));
  const findings = [];
  let mismatchMinor = 0;
  let merchantLiabilitiesMinor = 0;
  for (const wallet of wallets) {
    const ledger = balanceByWallet.get(String(wallet._id)) || { debits: 0, credits: 0, entries: 0 };
    const ledgerBalance = ledger.credits - ledger.debits;
    const projectedTotal = wallet.availableMinor + wallet.reservedMinor + wallet.pendingMinor;
    if (projectedTotal !== ledgerBalance) {
      mismatchMinor += Math.abs(projectedTotal - ledgerBalance);
      findings.push({ code: 'WALLET_PROJECTION_MISMATCH', message: 'Wallet total projection differs from posted ledger balance', details: { walletId: wallet._id, availableMinor: wallet.availableMinor, reservedMinor: wallet.reservedMinor, pendingMinor: wallet.pendingMinor, projectedTotal, ledgerMinor: ledgerBalance } });
    }
    if (wallet.availableMinor < 0 || wallet.reservedMinor < 0 || wallet.pendingMinor < 0) {
      findings.push({ code: 'NEGATIVE_WALLET_PROJECTION', message: 'Wallet projection contains a negative balance', details: { walletId: wallet._id } });
    }
    merchantLiabilitiesMinor += wallet.availableMinor + wallet.reservedMinor + wallet.pendingMinor;
  }
  const totals = await LedgerTransaction.aggregate([{ $match: { status: 'POSTED' } }, { $group: { _id: '$currency', debitMinor: { $sum: '$debitMinor' }, creditMinor: { $sum: '$creditMinor' }, count: { $sum: 1 } } }]);
  const totalsBalanced = totals.every((total) => total.debitMinor === total.creditMinor);
  if (!totalsBalanced) {
    mismatchMinor += totals.reduce((sum, total) => sum + Math.abs(total.debitMinor - total.creditMinor), 0);
    findings.push({ code: 'LEDGER_OUT_OF_BALANCE', message: 'Posted ledger transaction totals are not balanced', details: { totals } });
  }
  const existing = await Reconciliation.findOne({ runDate: normalizedDate, provider });
  if (existing) throw new AppError(409, 'RECONCILIATION_ALREADY_RUN', 'Reconciliation has already run for this provider and date');
  const reconciliation = await Reconciliation.create({ runDate: normalizedDate, provider, status: findings.length ? 'MISMATCH' : 'PASSED', merchantLiabilitiesMinor, mismatchMinor, findings, completedAt: new Date() });
  return { reconciliation, findings, totals, walletCount: wallets.length };
}