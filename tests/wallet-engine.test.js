import test from 'node:test';
import assert from 'node:assert/strict';
import { assertBalancedEntries } from '../src/utils/ledger.js';

test('internal payment and reversal entries are balanced compensating journals', () => {
  const payment = [{ walletId: 'customer', side: 'DEBIT', amountMinor: 1250 }, { walletId: 'merchant', side: 'CREDIT', amountMinor: 1250 }];
  const reversal = [{ walletId: 'customer', side: 'CREDIT', amountMinor: 1250 }, { walletId: 'merchant', side: 'DEBIT', amountMinor: 1250 }];
  assert.equal(assertBalancedEntries(payment), true);
  assert.equal(assertBalancedEntries(reversal), true);
});