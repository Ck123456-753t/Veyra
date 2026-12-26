import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const requiredInProduction = ['MONGO_URI', 'SESSION_SECRET'];
const productionPlaceholders = ['CHANGE_', 'REPLACE_', 'replace-with-', 'example.com'];

function envBoolean(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function isPlaceholder(value) {
  const normalized = String(value || '').toLowerCase();
  return !normalized || productionPlaceholders.some((marker) => normalized.includes(marker.toLowerCase()));
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5001),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/Veyra?replicaSet=rs0',
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'veyra_session',
  sessionTtlDays: Number(process.env.SESSION_TTL_DAYS || 14),
  sessionSecret: process.env.SESSION_SECRET || 'development-only-change-me',
  frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5001',
  logLevel: process.env.LOG_LEVEL || 'info',
  mpesaEnvironment: process.env.MPESA_ENV || 'sandbox',
  mpesaBaseUrl: process.env.MPESA_BASE_URL || '',
  mpesaEnabled: envBoolean(process.env.MPESA_ENABLED),
  mpesaConsumerKey: process.env.MPESA_CONSUMER_KEY || '',
  mpesaConsumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
  mpesaShortcode: process.env.MPESA_SHORTCODE || '',
  mpesaPasskey: process.env.MPESA_PASSKEY || '',
  mpesaCallbackUrl: process.env.MPESA_CALLBACK_URL || '',
  mpesaWebhookSecret: process.env.MPESA_WEBHOOK_SECRET || '',
  mpesaSettlementWalletId: process.env.MPESA_SETTLEMENT_WALLET_ID || '',
  mpesaSettlementAccountReference: process.env.MPESA_SETTLEMENT_ACCOUNT_REFERENCE || '',
  payoutEnabled: envBoolean(process.env.PAYOUT_ENABLED),
  mpesaB2cInitiatorName: process.env.MPESA_B2C_INITIATOR_NAME || '',
  mpesaB2cSecurityCredential: process.env.MPESA_B2C_SECURITY_CREDENTIAL || '',
  mpesaB2cQueueTimeoutUrl: process.env.MPESA_B2C_QUEUE_TIMEOUT_URL || '',
  mpesaB2cResultUrl: process.env.MPESA_B2C_RESULT_URL || '',
  mpesaB2cCommandId: process.env.MPESA_B2C_COMMAND_ID || 'BusinessPayment',
  mpesaB2cPartyBType: process.env.MPESA_B2C_PARTY_B_TYPE || '4',
  mpesaB2cRemarks: process.env.MPESA_B2C_REMARKS || 'Veyra merchant payout',
  mpesaB2cOccasion: process.env.MPESA_B2C_OCCASION || 'Veyra payout',
  highValueRiskThresholdMinor: Number(process.env.HIGH_VALUE_RISK_THRESHOLD_MINOR || 100000),
  isProduction: process.env.NODE_ENV === 'production'
};

export function getProductionConfigurationIssues(config = env) {
  if (!config.isProduction) return [];
  const issues = [];
  if (isPlaceholder(config.mongoUri)) issues.push('MONGO_URI must be replaced with the rotated production MongoDB URI');
  if (config.sessionSecret.length < 32 || isPlaceholder(config.sessionSecret)) issues.push('SESSION_SECRET must be a non-placeholder value of at least 32 characters in production');
  if (isPlaceholder(config.frontendOrigin) || !config.frontendOrigin.startsWith('https://')) issues.push('FRONTEND_ORIGIN must be a real HTTPS production origin');
  if (config.mpesaEnabled) {
    const requiredMpesa = [
      ['MPESA_CONSUMER_KEY', config.mpesaConsumerKey],
      ['MPESA_CONSUMER_SECRET', config.mpesaConsumerSecret],
      ['MPESA_SHORTCODE', config.mpesaShortcode],
      ['MPESA_PASSKEY', config.mpesaPasskey],
      ['MPESA_CALLBACK_URL', config.mpesaCallbackUrl],
      ['MPESA_WEBHOOK_SECRET', config.mpesaWebhookSecret],
      ['MPESA_SETTLEMENT_WALLET_ID', config.mpesaSettlementWalletId]
    ];
    const missing = requiredMpesa.filter(([, value]) => isPlaceholder(value)).map(([key]) => key);
    if (missing.length) issues.push(`Safaricom is enabled but missing production variables: ${missing.join(', ')}`);
    if (config.mpesaEnvironment !== 'production') issues.push('MPESA_ENV must be production when MPESA_ENABLED=true');
    if (config.mpesaBaseUrl && !config.mpesaBaseUrl.startsWith('https://')) issues.push('MPESA_BASE_URL must be HTTPS when Safaricom is enabled');
    if (!config.mpesaCallbackUrl.startsWith('https://')) issues.push('MPESA_CALLBACK_URL must be an HTTPS URL when Safaricom is enabled');
    if (config.mpesaWebhookSecret.length < 32) issues.push('MPESA_WEBHOOK_SECRET must be at least 32 characters when Safaricom is enabled');
  }
  if (config.payoutEnabled) {
    const requiredPayout = [
      ['MPESA_B2C_INITIATOR_NAME', config.mpesaB2cInitiatorName],
      ['MPESA_B2C_SECURITY_CREDENTIAL', config.mpesaB2cSecurityCredential],
      ['MPESA_B2C_QUEUE_TIMEOUT_URL', config.mpesaB2cQueueTimeoutUrl],
      ['MPESA_B2C_RESULT_URL', config.mpesaB2cResultUrl]
    ];
    const missingPayout = requiredPayout.filter(([, value]) => isPlaceholder(value)).map(([key]) => key);
    if (missingPayout.length) issues.push(`Payouts are enabled but missing production variables: ${missingPayout.join(', ')}`);
    if (config.mpesaEnvironment !== 'production') issues.push('MPESA_ENV must be production when PAYOUT_ENABLED=true');
    if (config.mpesaB2cQueueTimeoutUrl && !config.mpesaB2cQueueTimeoutUrl.startsWith('https://')) issues.push('MPESA_B2C_QUEUE_TIMEOUT_URL must be HTTPS when payouts are enabled');
    if (config.mpesaB2cResultUrl && !config.mpesaB2cResultUrl.startsWith('https://')) issues.push('MPESA_B2C_RESULT_URL must be HTTPS when payouts are enabled');
  }
  return issues;
}

export function assertProductionEnvironment() {
  if (!env.isProduction) return;
  const issues = getProductionConfigurationIssues();
  if (issues.length) throw new Error(`Production configuration invalid: ${issues.join('; ')}`);
}