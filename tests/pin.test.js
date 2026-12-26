import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidTransactionPin } from '../src/services/security-service.js';

test('transaction PIN validation accepts exactly six digits', () => {
  assert.equal(isValidTransactionPin('123456'), true);
  assert.equal(isValidTransactionPin('12345'), false);
  assert.equal(isValidTransactionPin('1234567'), false);
  assert.equal(isValidTransactionPin('12a456'), false);
  assert.equal(isValidTransactionPin(''), false);
});