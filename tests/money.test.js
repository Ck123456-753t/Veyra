import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMinorAmount, formatMinorAmount } from '../src/utils/money.js';

test('parses KES amounts into integer cents without floating point arithmetic', () => {
  assert.equal(parseMinorAmount('1000', 'KES'), 100000);
  assert.equal(parseMinorAmount('10.5', 'KES'), 1050);
  assert.equal(parseMinorAmount('0.01', 'KES'), 1);
  assert.equal(formatMinorAmount(12345, 'KES'), '123.45');
  assert.equal(parseMinorAmount('90071992547409.91', 'KES'), Number.MAX_SAFE_INTEGER);
});

test('rejects unsafe or malformed financial amounts', () => {
  for (const value of ['', '0', '-1', '1e3', 'NaN', '1.234']) {
    assert.throws(() => parseMinorAmount(value, 'KES'));
  }
  assert.throws(() => parseMinorAmount('10.00', 'USD'));
  assert.throws(() => parseMinorAmount('90071992547409.92', 'KES'));
});