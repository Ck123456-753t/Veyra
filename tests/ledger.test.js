import test from 'node:test';
import assert from 'node:assert/strict';
import { assertBalancedEntries, assertJournalAmount, buildInternalPaymentEntries, projectedBalanceAfterEntry } from '../src/utils/ledger.js';

test('customer payment journal is balanced', () => {
  const entries = buildInternalPaymentEntries({ customerWalletId: 'customer', merchantWalletId: 'merchant', amountMinor: 100000 });
  assert.equal(assertBalancedEntries(entries), true);
  assert.equal(entries.filter((entry) => entry.side === 'DEBIT')[0].amountMinor, 100000);
  assert.equal(entries.filter((entry) => entry.side === 'CREDIT')[0].amountMinor, 100000);
});

test('unbalanced journals fail closed', () => {
  assert.throws(() => assertBalancedEntries([{ side: 'DEBIT', amountMinor: 100 }, { side: 'CREDIT', amountMinor: 99 }]));
  assert.throws(() => assertBalancedEntries([{ side: 'DEBIT', amountMinor: 100 }]));
});

test('journal amount must match both sides and projections cannot go negative', () => {
  const entries = buildInternalPaymentEntries({ customerWalletId: 'customer', merchantWalletId: 'merchant', amountMinor: 500 });
  assert.equal(assertJournalAmount(500, entries), true);
  assert.throws(() => assertJournalAmount(499, entries));
  assert.equal(projectedBalanceAfterEntry(1000, { side: 'DEBIT', amountMinor: 400 }), 600);
  assert.equal(projectedBalanceAfterEntry(1000, { side: 'CREDIT', amountMinor: 400 }), 1400);
  assert.throws(() => projectedBalanceAfterEntry(100, { side: 'DEBIT', amountMinor: 101 }));
});