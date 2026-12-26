import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Wallet } from '../models/Wallet.js';
import { LedgerAccount } from '../models/LedgerAccount.js';
import { LedgerEntry } from '../models/LedgerEntry.js';
import { reference } from '../utils/ids.js';

export function planLedgerBackfill({ wallets, ledgerAccounts, ledgerBalances = new Map() }) {
  const accountsByWallet = new Map(ledgerAccounts.map((account) => [String(account.walletId), account]));
  const actions = [];
  const blockers = [];
  for (const wallet of wallets) {
    const walletId = String(wallet._id);
    const account = accountsByWallet.get(walletId);
    const projectionFields = ['availableMinor', 'reservedMinor', 'pendingMinor'];
    const missingProjection = projectionFields.filter((field) => wallet[field] === undefined || wallet[field] === null);
    const ledgerBalance = Number(ledgerBalances.get(walletId) || 0);
    if (missingProjection.length && ledgerBalance !== 0) {
      blockers.push({ walletId, code: 'MISSING_PROJECTION_WITH_NONZERO_LEDGER', fields: missingProjection, ledgerBalance });
      continue;
    }
    if (missingProjection.length) actions.push({ type: 'INITIALIZE_PROJECTION_FIELDS', walletId, fields: Object.fromEntries(missingProjection.map((field) => [field, 0])) });
    if (!account) actions.push({ type: 'CREATE_LEDGER_ACCOUNT', walletId, currency: wallet.currency || 'KES', accountReference: reference('VYR-LDG') });
    else if (account.currency !== (wallet.currency || 'KES')) blockers.push({ walletId, code: 'LEDGER_CURRENCY_MISMATCH', walletCurrency: wallet.currency, ledgerCurrency: account.currency });
  }
  return { actions, blockers, safe: blockers.length === 0 };
}

async function loadPlan() {
  const wallets = await Wallet.find().lean();
  const ledgerAccounts = await LedgerAccount.find().lean();
  const balances = await LedgerEntry.aggregate([
    { $group: { _id: '$walletId', debits: { $sum: { $cond: [{ $eq: ['$side', 'DEBIT'] }, '$amountMinor', 0] } }, credits: { $sum: { $cond: [{ $eq: ['$side', 'CREDIT'] }, '$amountMinor', 0] } } } }
  ]);
  return planLedgerBackfill({ wallets, ledgerAccounts, ledgerBalances: new Map(balances.map((row) => [String(row._id), row.credits - row.debits])) });
}

export async function runLedgerBackfill({ dryRun = true } = {}) {
  const plan = await loadPlan();
  if (!plan.safe) return { ...plan, applied: false };
  if (dryRun) return { ...plan, applied: false };
  const session = await mongoose.startSession();
  try {
    let applied = 0;
    await session.withTransaction(async () => {
      for (const action of plan.actions) {
        if (action.type === 'INITIALIZE_PROJECTION_FIELDS') {
          await Wallet.updateOne({ _id: action.walletId }, { $set: action.fields }, { session });
        } else if (action.type === 'CREATE_LEDGER_ACCOUNT') {
          await LedgerAccount.create([{ walletId: action.walletId, currency: action.currency, accountReference: action.accountReference }], { session });
        }
        applied += 1;
      }
    });
    return { ...plan, applied: true, appliedCount: applied };
  } finally { await session.endSession(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dryRun = !process.argv.includes('--apply');
  try {
    await mongoose.connect(env.mongoUri, { dbName: 'Veyra', serverSelectionTimeoutMS: 5000 });
    const result = await runLedgerBackfill({ dryRun });
    console.log(JSON.stringify({ dryRun, ...result }, null, 2));
    process.exitCode = result.safe ? 0 : 2;
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}