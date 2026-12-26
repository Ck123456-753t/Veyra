import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/utils/errors.js';

test('financial errors preserve explicit API status and code', () => {
  const error = new AppError(409, 'INSUFFICIENT_FUNDS', 'Balance is too low');
  assert.equal(error.statusCode, 409);
  assert.equal(error.code, 'INSUFFICIENT_FUNDS');
});