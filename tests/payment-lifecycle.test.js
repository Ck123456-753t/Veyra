import test from 'node:test';
import assert from 'node:assert/strict';

function authorizationReceipt({ userId, at = new Date('2026-12-26T00:00:00.000Z') }) {
  return { authorizationMethod: 'TRANSACTION_PIN', authorizedAt: at, authorizedBy: userId };
}

function isAuthorized(payment) {
  return payment?.status !== 'REVERSED' && Boolean(payment?.authorizedAt && payment?.authorizedBy);
}

test('successful payment authorization records a non-empty receipt', () => {
  const receipt = authorizationReceipt({ userId: 'customer-1' });
  assert.equal(receipt.authorizationMethod, 'TRANSACTION_PIN');
  assert.equal(receipt.authorizedBy, 'customer-1');
  assert.equal(receipt.authorizedAt.toISOString(), '2026-12-26T00:00:00.000Z');
});

test('authorization is not inferred for legacy payments', () => {
  assert.equal(isAuthorized({ status: 'SUCCEEDED' }), false);
  assert.equal(isAuthorized({ status: 'SUCCEEDED', authorizedAt: new Date() }), false);
  assert.equal(isAuthorized({ status: 'SUCCEEDED', authorizedBy: 'customer-1' }), false);
});

test('reversed payments are never considered authorized for a new operation', () => {
  assert.equal(isAuthorized({ status: 'REVERSED', authorizedAt: new Date(), authorizedBy: 'customer-1' }), false);
});