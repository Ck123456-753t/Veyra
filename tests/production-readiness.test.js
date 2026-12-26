import test from 'node:test';
import assert from 'node:assert/strict';
import { getProductionConfigurationIssues } from '../src/config/env.js';

const validBase = {
  isProduction: true,
  mongoUri: 'mongodb+srv://rotated-user:rotated-password@cluster.example.net/Veyra',
  sessionSecret: 'a'.repeat(64),
  frontendOrigin: 'https://veyra.example.net',
  mpesaEnabled: false,
  mpesaEnvironment: 'production',
  mpesaConsumerKey: '',
  mpesaConsumerSecret: '',
  mpesaShortcode: '',
  mpesaPasskey: '',
  mpesaCallbackUrl: '',
  mpesaWebhookSecret: '',
  mpesaSettlementWalletId: ''
};

test('production readiness accepts a valid internal-only configuration', () => {
  assert.deepEqual(getProductionConfigurationIssues(validBase), []);
});

test('production readiness rejects placeholders and insecure origins', () => {
  const issues = getProductionConfigurationIssues({ ...validBase, mongoUri: 'REPLACE_WITH_ROTATED_MONGODB_URI', frontendOrigin: 'http://localhost:5001' });
  assert.equal(issues.some((issue) => issue.includes('MONGO_URI')), true);
  assert.equal(issues.some((issue) => issue.includes('FRONTEND_ORIGIN')), true);
});

test('production readiness requires all Safaricom values when enabled', () => {
  const issues = getProductionConfigurationIssues({ ...validBase, mpesaEnabled: true });
  assert.equal(issues.some((issue) => issue.includes('Safaricom is enabled')), true);
  assert.equal(issues.some((issue) => issue.includes('MPESA_CALLBACK_URL')), true);
});