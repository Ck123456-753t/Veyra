import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signMpesaWebhook, verifyMpesaWebhookSignature } from '../src/integrations/mpesa.js';
import { classifyHighValueRisk } from '../src/utils/risk.js';
import { planLedgerBackfill } from '../src/scripts/ledger-backfill.js';

test('M-Pesa webhook signatures are deterministic and reject tampering', () => {
  const body = Buffer.from('{"eventId":"evt-1","status":"FAILED"}');
  const secret = 'phase-5-test-secret';
  const signature = signMpesaWebhook(body, secret);
  assert.equal(signature, crypto.createHmac('sha256', secret).update(body).digest('hex'));
  assert.equal(verifyMpesaWebhookSignature(body, signature, secret), true);
  assert.throws(() => verifyMpesaWebhookSignature(Buffer.from('{}'), signature, secret), /invalid/i);
});

test('high-value risk classification is deterministic and threshold based', () => {
  assert.equal(classifyHighValueRisk(99999, 100000), null);
  assert.deepEqual(classifyHighValueRisk(100000, 100000, 'HIGH_VALUE_PAYMENT'), { type: 'HIGH_VALUE_PAYMENT', severity: 'HIGH', score: 80 });
});

test('ledger backfill creates only missing safe records and blocks ambiguous projections', () => {
  const safe = planLedgerBackfill({ wallets: [{ _id: 'w1', currency: 'KES', availableMinor: 0, reservedMinor: 0, pendingMinor: 0 }], ledgerAccounts: [], ledgerBalances: new Map([['w1', 0]]) });
  assert.equal(safe.safe, true);
  assert.equal(safe.actions[0].type, 'CREATE_LEDGER_ACCOUNT');
  const blocked = planLedgerBackfill({ wallets: [{ _id: 'w2', currency: 'KES', reservedMinor: 0, pendingMinor: 0 }], ledgerAccounts: [], ledgerBalances: new Map([['w2', 500]]) });
  assert.equal(blocked.safe, false);
  assert.equal(blocked.blockers[0].code, 'MISSING_PROJECTION_WITH_NONZERO_LEDGER');
});