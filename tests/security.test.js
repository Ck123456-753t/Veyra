import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret, decryptSecret, generateBase32Secret, totpCode, verifyTotp } from '../src/utils/security.js';

test('encrypted MFA secrets round-trip without exposing plaintext storage', () => {
  const encrypted = encryptSecret('VEYRA-TEST-SECRET');
  assert.notEqual(encrypted, 'VEYRA-TEST-SECRET');
  assert.equal(decryptSecret(encrypted), 'VEYRA-TEST-SECRET');
});

test('TOTP codes verify for the same time step and reject malformed codes', () => {
  const secret = generateBase32Secret();
  const now = 1_700_000_000_000;
  const code = totpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotp(secret, code, now), true);
  assert.equal(verifyTotp(secret, 'abc123', now), false);
});