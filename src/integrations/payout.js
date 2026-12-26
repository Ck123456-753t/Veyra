import { env } from '../config/env.js';
import { getDarajaAccessToken, normalizeMpesaPhone } from './mpesa.js';
import { AppError } from '../utils/errors.js';
import { decryptSecret } from '../utils/security.js';

function mpesaBaseUrl() { return env.mpesaBaseUrl || (env.mpesaEnvironment === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'); }

async function providerFetch(path, options = {}) {
  const response = await fetch(`${mpesaBaseUrl()}${path}`, { ...options, signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json', ...(options.headers || {}) } });
  const text = await response.text(); let body; try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) throw new AppError(502, 'PAYOUT_PROVIDER_ERROR', 'Safaricom rejected the payout request', { status: response.status, provider: body });
  return body;
}

function decodeDestination(encryptedDetails) {
  try { const decrypted = decryptSecret(encryptedDetails); try { return JSON.parse(decrypted); } catch { return { phoneNumber: decrypted }; } }
  catch { throw new AppError(409, 'PAYOUT_DESTINATION_UNREADABLE', 'The approved M-Pesa destination cannot be decrypted'); }
}

export async function requestPayout({ withdrawal, destination }) {
  if (!env.payoutEnabled) throw new AppError(503, 'PAYOUT_DISABLED', 'External payouts are disabled until the approved provider is enabled');
  if (!env.mpesaB2cInitiatorName || !env.mpesaB2cSecurityCredential || !env.mpesaB2cQueueTimeoutUrl || !env.mpesaB2cResultUrl) throw new AppError(503, 'PAYOUT_NOT_CONFIGURED', 'Approved Daraja B2C configuration is required');
  if (!destination?.encryptedDetails) throw new AppError(409, 'PAYOUT_DESTINATION_UNREADABLE', 'The approved M-Pesa destination is unavailable');
  const details = decodeDestination(destination.encryptedDetails); const phone = normalizeMpesaPhone(details.phoneNumber || details.phone || details.msisdn); const accessToken = await getDarajaAccessToken();
  const payload = { OriginatorConversationID: withdrawal.reference, InitiatorName: env.mpesaB2cInitiatorName, SecurityCredential: env.mpesaB2cSecurityCredential, CommandID: env.mpesaB2cCommandId, Amount: withdrawal.amountMinor / 100, PartyA: env.mpesaShortcode, PartyB: phone, Remarks: env.mpesaB2cRemarks, QueueTimeOutURL: env.mpesaB2cQueueTimeoutUrl, ResultURL: env.mpesaB2cResultUrl, Occasion: env.mpesaB2cOccasion };
  return providerFetch('/mpesa/b2c/v1/paymentrequest', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}