import { AppError } from './errors.js';

export function buildInternalPaymentEntries({ customerWalletId, merchantWalletId, amountMinor }) {
  return [
    { walletId: customerWalletId, side: 'DEBIT', amountMinor },
    { walletId: merchantWalletId, side: 'CREDIT', amountMinor }
  ];
}

export function assertBalancedEntries(entries) {
  if (!Array.isArray(entries) || entries.length < 2) throw new AppError(500, 'UNBALANCED_LEDGER', 'A journal needs at least two entries');
  const accountIds = entries.map((entry) => String(entry.walletId || entry.ledgerAccountId || ''));
  if (accountIds.some((id) => !id || id === 'undefined')) throw new AppError(500, 'INVALID_LEDGER', 'Every journal entry must identify a wallet or ledger account');
  if (new Set(accountIds).size !== accountIds.length) throw new AppError(500, 'INVALID_LEDGER', 'A journal cannot post multiple entries to the same account');
  if (entries.some((entry) => !Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0 || !['DEBIT', 'CREDIT'].includes(entry.side) || !['available', 'reserved', 'pending'].includes(entry.bucket || 'available'))) throw new AppError(500, 'INVALID_LEDGER', 'Ledger entries must have a valid side, bucket and positive integer amount');
  const debit = entries.filter((entry) => entry.side === 'DEBIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  const credit = entries.filter((entry) => entry.side === 'CREDIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)) throw new AppError(500, 'INVALID_LEDGER', 'Ledger totals exceed the safe integer range');
  if (debit <= 0 || debit !== credit) throw new AppError(500, 'UNBALANCED_LEDGER', 'Ledger debits must equal credits');
  return true;
}

export function assertJournalAmount(amountMinor, entries) {
  const debit = entries.filter((entry) => entry.side === 'DEBIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  const credit = entries.filter((entry) => entry.side === 'CREDIT').reduce((sum, entry) => sum + entry.amountMinor, 0);
  if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit) || !Number.isSafeInteger(amountMinor) || amountMinor <= 0 || debit !== amountMinor || credit !== amountMinor) throw new AppError(500, 'INVALID_JOURNAL_AMOUNT', 'Journal amount must equal total debits and credits within the safe integer range');
  return true;
}

export function projectedBalanceAfterEntry(availableMinor, { side, amountMinor }) {
  if (!Number.isSafeInteger(availableMinor) || !Number.isSafeInteger(amountMinor)) throw new AppError(500, 'INVALID_MONEY_STATE', 'Wallet projections require safe integer amounts');
  const next = side === 'CREDIT' ? availableMinor + amountMinor : availableMinor - amountMinor;
  if (next < 0 || !Number.isSafeInteger(next)) throw new AppError(409, 'NEGATIVE_BALANCE', 'The posting would create a negative wallet balance');
  return next;
}