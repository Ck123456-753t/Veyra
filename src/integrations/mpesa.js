import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Deposit } from '../models/Deposit.js';
import { LedgerAccount } from '../models/LedgerAccount.js';
import { Wallet } from '../models/Wallet.js';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { Withdrawal } from '../models/Withdrawal.js';
import { ensureProviderLedgerAccount, postBalancedJournal, withLedgerTransaction, consumeWalletReservation, releaseWalletReservation } from '../services/wallet-engine.js';
import { AppError } from '../utils/errors.js';
import { reference } from '../utils/ids.js';

function sha256(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function signatureHex(signature) { const value = String(signature || '').trim().replace(/^sha256=/i, ''); return /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null; }

export function signMpesaWebhook(rawBody, secret = env.mpesaWebhookSecret) {
  if (!secret) throw new AppError(503, 'MPESA_WEBHOOK_NOT_CONFIGURED', 'M-Pesa webhook verification is not configured');
  return crypto.createHmac('sha256', secret).update(Buffer.from(rawBody)).digest('hex');
}

export function verifyMpesaWebhookSignature(rawBody, signature, secret = env.mpesaWebhookSecret) {
  const expected = signMpesaWebhook(rawBody, secret); const provided = signatureHex(signature);
  if (!provided) throw new AppError(401, 'INVALID_MPESA_SIGNATURE', 'M-Pesa webhook signature is missing or malformed');
  const expectedBuffer = Buffer.from(expected, 'hex'); const providedBuffer = Buffer.from(provided, 'hex');
  if (expectedBuffer.length !== providedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, providedBuffer)) throw new AppError(401, 'INVALID_MPESA_SIGNATURE', 'M-Pesa webhook signature is invalid');
  return true;
}

function mpesaBaseUrl() { return env.mpesaBaseUrl || (env.mpesaEnvironment === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'); }
function timestamp(date = new Date()) { const shifted = new Date(date.getTime() + 3 * 60 * 60 * 1000); const pad = (v) => String(v).padStart(2, '0'); return `${shifted.getUTCFullYear()}${pad(shifted.getUTCMonth() + 1)}${pad(shifted.getUTCDate())}${pad(shifted.getUTCHours())}${pad(shifted.getUTCMinutes())}${pad(shifted.getUTCSeconds())}`; }

export function normalizeMpesaPhone(value) {
  const raw = String(value || '').trim().replace(/[\s()-]/g, '');
  if (/^07\d{8}$/.test(raw) || /^01\d{8}$/.test(raw)) return `254${raw.slice(1)}`;
  if (/^254(?:7|1)\d{8}$/.test(raw)) return raw;
  if (/^\+254(?:7|1)\d{8}$/.test(raw)) return raw.slice(1);
  throw new AppError(400, 'INVALID_MPESA_PHONE', 'Provide a valid Kenyan M-Pesa phone number');
}

function amountKes(amountMinor) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor % 100 !== 0) throw new AppError(400, 'MPESA_AMOUNT_NOT_WHOLE', 'M-Pesa amounts must be a positive whole KES amount');
  return amountMinor / 100;
}

async function darajaFetch(path, options = {}) {
  const response = await fetch(`${mpesaBaseUrl()}${path}`, { ...options, signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json', ...(options.headers || {}) } });
  const text = await response.text(); let body; try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) throw new AppError(502, 'MPESA_PROVIDER_ERROR', 'Safaricom rejected the provider request', { status: response.status, provider: body });
  return body;
}

export async function getDarajaAccessToken() {
  if (!env.mpesaConsumerKey || !env.mpesaConsumerSecret) throw new AppError(503, 'MPESA_NOT_CONFIGURED', 'Approved Daraja consumer credentials are required');
  const authorization = Buffer.from(`${env.mpesaConsumerKey}:${env.mpesaConsumerSecret}`).toString('base64');
  const body = await darajaFetch('/oauth/v1/generate?grant_type=client_credentials', { headers: { Authorization: `Basic ${authorization}` } });
  if (!body.access_token) throw new AppError(502, 'MPESA_PROVIDER_ERROR', 'Safaricom did not return an access token');
  return body.access_token;
}

export function buildStkPushPayload({ phone, amountMinor, accountReference, at = new Date() }) {
  const normalizedPhone = normalizeMpesaPhone(phone); const amount = amountKes(amountMinor); const when = timestamp(at);
  if (!env.mpesaShortcode || !env.mpesaPasskey || !env.mpesaCallbackUrl) throw new AppError(503, 'MPESA_NOT_CONFIGURED', 'Approved Daraja STK configuration is required');
  return { BusinessShortCode: env.mpesaShortcode, Password: Buffer.from(`${env.mpesaShortcode}${env.mpesaPasskey}${when}`).toString('base64'), Timestamp: when, TransactionType: 'CustomerPayBillOnline', Amount: amount, PartyA: normalizedPhone, PartyB: env.mpesaShortcode, PhoneNumber: normalizedPhone, CallBackURL: env.mpesaCallbackUrl, AccountReference: String(accountReference).slice(0, 12), TransactionDesc: 'Veyra wallet deposit' };
}

export async function initiateStkPush({ phone, amountMinor, accountReference }) {
  const accessToken = await getDarajaAccessToken();
  return darajaFetch('/mpesa/stkpush/v1/processrequest', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(buildStkPushPayload({ phone, amountMinor, accountReference })) });
}

export async function initiateDeposit({ userId, accountId, phone, amountMinor, idempotencyKey, ipAddress }) {
  if (!env.mpesaEnabled) throw new AppError(503, 'MPESA_DISABLED', 'Safaricom deposits are disabled until production provider configuration is enabled');
  if (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120) throw new AppError(400, 'IDEMPOTENCY_REQUIRED', 'Provide an Idempotency-Key header');
  amountKes(amountMinor); const existing = await Deposit.findOne({ userId, idempotencyKey }); if (existing) return { deposit: existing, idempotent: true };
  const normalizedPhone = normalizeMpesaPhone(phone); const deposit = await Deposit.create({ reference: reference('VYR-DPS'), userId, accountId, amountMinor, currency: 'KES', provider: 'MPESA_DARAJA', idempotencyKey, phoneMasked: `${normalizedPhone.slice(0, 6)}******${normalizedPhone.slice(-2)}` });
  try {
    const provider = await initiateStkPush({ phone: normalizedPhone, amountMinor, accountReference: deposit.reference });
    deposit.providerRequestId = provider.CheckoutRequestID || provider.checkoutRequestID; deposit.merchantRequestId = provider.MerchantRequestID || provider.merchantRequestID; deposit.providerResponse = provider;
    if (String(provider.ResponseCode || '0') !== '0' && provider.ResponseCode !== undefined) { deposit.status = 'FAILED'; deposit.failureCode = String(provider.ResponseCode); deposit.failureReason = provider.ResponseDescription || provider.CustomerMessage || 'Safaricom rejected the deposit request'; }
    await deposit.save(); await AuditLog.create({ actorUserId: userId, action: 'MPESA_DEPOSIT_INITIATED', targetType: 'Deposit', targetId: deposit._id, metadata: { amountMinor, providerRequestId: deposit.providerRequestId }, ipAddress }); return { deposit, idempotent: false };
  } catch (error) { deposit.status = 'FAILED'; deposit.failureCode = error.code || 'MPESA_PROVIDER_ERROR'; deposit.failureReason = error.message; await deposit.save(); throw error; }
}

function itemMap(items = []) { return new Map(items.filter((item) => item && item.Name).map((item) => [String(item.Name), item.Value])); }
function nativeStk(body) { const callback = body.Body.stkCallback; const items = itemMap(callback.CallbackMetadata?.Item); const success = Number(callback.ResultCode) === 0; const eventId = String(callback.CheckoutRequestID || callback.MerchantRequestID || '').trim(); return { kind: 'DEPOSIT', eventId, eventType: 'MPESA_STK_CALLBACK', status: success ? 'SUCCESS' : 'FAILED', providerReference: String(items.get('MpesaReceiptNumber') || eventId), providerRequestId: String(callback.CheckoutRequestID || '').trim() || null, merchantRequestId: String(callback.MerchantRequestID || '').trim() || null, depositReference: String(body.depositReference || body.accountReference || '').trim() || null, amountMinor: items.has('Amount') ? Math.round(Number(items.get('Amount')) * 100) : undefined, currency: 'KES', failureCode: success ? null : String(callback.ResultCode), failureReason: success ? null : callback.ResultDesc }; }
function nativeB2c(body) { const result = body.Result; const params = itemMap(result.ResultParameters?.ResultParameter); const success = Number(result.ResultCode) === 0; const eventId = String(result.ConversationID || result.OriginatorConversationID || '').trim(); const amount = params.get('TransactionAmount') || params.get('Amount'); return { kind: 'WITHDRAWAL', eventId, eventType: 'MPESA_B2C_CALLBACK', status: success ? 'SUCCESS' : 'FAILED', providerReference: String(params.get('TransactionID') || result.TransactionID || eventId), providerRequestId: String(result.ConversationID || '').trim() || null, withdrawalReference: String(body.withdrawalReference || body.reference || '').trim() || null, amountMinor: amount === undefined ? undefined : Math.round(Number(amount) * 100), currency: 'KES', failureCode: success ? null : String(result.ResultCode), failureReason: success ? null : result.ResultDesc }; }

export function normalizeMpesaCallback(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'INVALID_MPESA_CALLBACK', 'M-Pesa callback must be a JSON object');
  if (body?.Body?.stkCallback) return nativeStk(body); if (body?.Result && (body.Result.ConversationID || body.Result.OriginatorConversationID)) return nativeB2c(body);
  const eventId = String(body.eventId || body.EventId || '').trim(); const eventType = String(body.eventType || body.EventType || 'DEPOSIT_RESULT').trim(); const kind = String(body.resourceType || body.kind || (body.withdrawalReference ? 'WITHDRAWAL' : 'DEPOSIT')).toUpperCase(); const providerReference = String(body.providerReference || body.transactionId || body.TransID || '').trim(); const status = String(body.status || body.result || '').trim().toUpperCase();
  if (!eventId || !providerReference || !['SUCCESS', 'FAILED'].includes(status) || !['DEPOSIT', 'WITHDRAWAL'].includes(kind)) throw new AppError(400, 'INVALID_MPESA_CALLBACK', 'M-Pesa callback requires eventId, providerReference and SUCCESS/FAILED status');
  return { kind, eventId, eventType, depositReference: String(body.depositReference || body.accountReference || '').trim() || null, withdrawalReference: String(body.withdrawalReference || body.reference || '').trim() || null, providerRequestId: String(body.providerRequestId || body.checkoutRequestId || body.ConversationID || '').trim() || null, providerReference, status, failureCode: body.failureCode || body.errorCode || null, failureReason: body.failureReason || body.errorMessage || null, amountMinor: body.amountMinor, currency: body.currency || 'KES' };
}

async function createOrLoadEvent(callback, rawBody, body) {
  const payloadHash = sha256(rawBody);
  try { return { event: await WebhookEvent.create({ provider: 'MPESA_DARAJA', eventId: callback.eventId, eventType: callback.eventType, resourceType: callback.kind, signatureVerified: true, payloadHash, payload: body, status: 'RECEIVED' }), duplicate: false }; }
  catch (error) { if (error?.code !== 11000) throw error; const event = await WebhookEvent.findOne({ provider: 'MPESA_DARAJA', eventId: callback.eventId }); if (!event || event.payloadHash !== payloadHash) throw new AppError(409, 'WEBHOOK_EVENT_CONFLICT', 'The M-Pesa event ID was already used with a different payload'); return { event, duplicate: ['PROCESSED', 'DUPLICATE'].includes(event.status) }; }
}

async function reconcileDeposit(callback, event) {
  return withLedgerTransaction(async (session) => {
    const query = callback.depositReference ? { reference: callback.depositReference, provider: 'MPESA_DARAJA' } : { provider: 'MPESA_DARAJA', $or: [{ providerRequestId: callback.providerRequestId }, { merchantRequestId: callback.merchantRequestId }] };
    const deposit = await Deposit.findOne(query).session(session); if (!deposit) throw new AppError(404, 'DEPOSIT_NOT_FOUND', 'No matching pending M-Pesa deposit was found');
    if (deposit.status !== 'PENDING') { await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'DUPLICATE', processedAt: new Date(), resourceId: deposit._id } }, { session }); return { duplicate: true, eventId: callback.eventId, status: deposit.status }; }
    if (callback.currency !== deposit.currency) throw new AppError(409, 'DEPOSIT_CURRENCY_MISMATCH', 'M-Pesa callback currency does not match the deposit');
    if (callback.status === 'SUCCESS' && (callback.amountMinor === undefined || Number(callback.amountMinor) !== deposit.amountMinor)) throw new AppError(409, 'DEPOSIT_AMOUNT_MISMATCH', 'M-Pesa callback amount does not match the deposit');
    if (callback.status === 'FAILED') { deposit.status = 'FAILED'; deposit.providerReference = callback.providerReference; deposit.failureCode = callback.failureCode || 'PROVIDER_FAILED'; deposit.failureReason = callback.failureReason || 'M-Pesa reported a failed deposit'; await deposit.save({ session }); await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'PROCESSED', processedAt: new Date(), resourceId: deposit._id } }, { session }); return { eventId: callback.eventId, depositStatus: deposit.status }; }
    const wallet = await Wallet.findOne({ accountId: deposit.accountId, currency: deposit.currency, status: 'ACTIVE' }).session(session); if (!wallet) throw new AppError(409, 'DEPOSIT_ACCOUNT_UNAVAILABLE', 'The deposit wallet is unavailable');
    const settlement = await ensureProviderLedgerAccount({ provider: 'MPESA_DARAJA', purpose: 'SETTLEMENT', currency: deposit.currency, accountReference: env.mpesaSettlementAccountReference || env.mpesaSettlementWalletId }, session);
    const journal = await postBalancedJournal({ type: 'PROVIDER_SETTLEMENT', amountMinor: deposit.amountMinor, currency: deposit.currency, idempotencyKey: `mpesa:settlement:${deposit._id}`, metadata: { provider: 'MPESA_DARAJA', providerReference: callback.providerReference, depositId: deposit._id, settlementAccount: settlement.accountReference }, entries: [{ ledgerAccountId: settlement._id, side: 'DEBIT', amountMinor: deposit.amountMinor }, { walletId: wallet._id, side: 'CREDIT', amountMinor: deposit.amountMinor }] }, session);
    deposit.status = 'SUCCEEDED'; deposit.providerReference = callback.providerReference; deposit.ledgerTransactionId = journal.ledgerTransaction._id; deposit.confirmedAt = new Date(); await deposit.save({ session }); await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'PROCESSED', processedAt: new Date(), resourceId: deposit._id } }, { session }); return { eventId: callback.eventId, depositStatus: deposit.status, ledgerTransactionId: journal.ledgerTransaction._id };
  });
}

async function reconcileWithdrawal(callback, event) {
  return withLedgerTransaction(async (session) => {
    const query = callback.withdrawalReference ? { reference: callback.withdrawalReference } : { $or: [{ providerRequestId: callback.providerRequestId }, { providerConversationId: callback.providerRequestId }] };
    const withdrawal = await Withdrawal.findOne(query).session(session); if (!withdrawal) throw new AppError(404, 'WITHDRAWAL_NOT_FOUND', 'No matching M-Pesa payout was found');
    if (['COMPLETED', 'REJECTED', 'FAILED', 'CANCELLED'].includes(withdrawal.status)) { await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'DUPLICATE', processedAt: new Date(), resourceId: withdrawal._id } }, { session }); return { duplicate: true, eventId: callback.eventId, status: withdrawal.status }; }
    if (callback.amountMinor !== undefined && Number(callback.amountMinor) !== withdrawal.amountMinor) throw new AppError(409, 'PAYOUT_AMOUNT_MISMATCH', 'M-Pesa payout amount does not match the withdrawal');
    if (callback.status === 'FAILED') { await releaseWalletReservation({ reservationId: withdrawal.reservationId }, session); withdrawal.status = 'FAILED'; withdrawal.providerReference = callback.providerReference; withdrawal.providerResultCode = callback.failureCode; withdrawal.failureCode = callback.failureCode || 'PAYOUT_FAILED'; withdrawal.failureReason = callback.failureReason || 'M-Pesa reported a failed payout'; withdrawal.failedAt = new Date(); await withdrawal.save({ session }); await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'PROCESSED', processedAt: new Date(), resourceId: withdrawal._id } }, { session }); return { eventId: callback.eventId, withdrawalStatus: withdrawal.status }; }
    const wallet = await Wallet.findOne({ accountId: withdrawal.merchantAccountId, currency: withdrawal.currency, status: 'ACTIVE' }).session(session); if (!wallet) throw new AppError(409, 'PAYOUT_ACCOUNT_UNAVAILABLE', 'The withdrawal wallet is unavailable');
    const payout = await ensureProviderLedgerAccount({ provider: 'MPESA_DARAJA', purpose: 'PAYOUT', currency: withdrawal.currency }, session);
    const journal = await postBalancedJournal({ type: 'PAYOUT', amountMinor: withdrawal.amountMinor, currency: withdrawal.currency, idempotencyKey: `mpesa:payout:${withdrawal._id}`, metadata: { provider: 'MPESA_DARAJA', providerReference: callback.providerReference, withdrawalId: withdrawal._id, payoutAccount: payout.accountReference }, entries: [{ walletId: wallet._id, side: 'DEBIT', amountMinor: withdrawal.amountMinor, bucket: 'reserved' }, { ledgerAccountId: payout._id, side: 'CREDIT', amountMinor: withdrawal.amountMinor }] }, session);
    await consumeWalletReservation({ reservationId: withdrawal.reservationId, alreadyPosted: true }, session); withdrawal.status = 'COMPLETED'; withdrawal.provider = 'MPESA_DARAJA'; withdrawal.providerReference = callback.providerReference; withdrawal.providerResultCode = callback.failureCode || '0'; withdrawal.ledgerTransactionId = journal.ledgerTransaction._id; withdrawal.completedAt = new Date(); await withdrawal.save({ session }); await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'PROCESSED', processedAt: new Date(), resourceId: withdrawal._id } }, { session }); return { eventId: callback.eventId, withdrawalStatus: withdrawal.status, ledgerTransactionId: journal.ledgerTransaction._id };
  });
}

export async function processMpesaWebhook({ rawBody, body, signature }) {
  if (!env.mpesaEnabled) throw new AppError(503, 'MPESA_DISABLED', 'Safaricom callbacks are disabled until production provider configuration is enabled');
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) throw new AppError(400, 'MISSING_RAW_CALLBACK', 'The raw callback body is required for signature verification');
  const callback = normalizeMpesaCallback(body); if (signature) verifyMpesaWebhookSignature(rawBody, signature); else if (!body?.Body?.stkCallback && !body?.Result) throw new AppError(401, 'INVALID_MPESA_SIGNATURE', 'A signed Veyra callback is required');
  const { event, duplicate } = await createOrLoadEvent(callback, rawBody, body); if (duplicate) return { duplicate: true, eventId: callback.eventId, status: event.status };
  try { return callback.kind === 'WITHDRAWAL' ? await reconcileWithdrawal(callback, event) : await reconcileDeposit(callback, event); }
  catch (error) { if ([400, 401, 404, 409].includes(error.statusCode)) await WebhookEvent.updateOne({ _id: event._id }, { $set: { status: 'REJECTED', rejectionReason: error.code, processedAt: new Date() } }); throw error; }
}