import { Account } from '../models/Account.js';
import { Wallet } from '../models/Wallet.js';
import { PaymentDestination } from '../models/PaymentDestination.js';
import { Withdrawal } from '../models/Withdrawal.js';
import { RiskEvent } from '../models/RiskEvent.js';
import { AuditLog } from '../models/AuditLog.js';
import { env } from '../config/env.js';
import { reference } from '../utils/ids.js';
import { AppError, notFound } from '../utils/errors.js';
import { parseMinorAmount } from '../utils/money.js';
import { classifyHighValueRisk } from '../utils/risk.js';
import { consumeWalletReservation, releaseWalletReservation, reserveWalletFunds, withLedgerTransaction } from './wallet-engine.js';
import { requestPayout } from '../integrations/payout.js';

export function withdrawalRisk(amountMinor) {
  return classifyHighValueRisk(amountMinor, env.highValueRiskThresholdMinor, 'HIGH_VALUE_WITHDRAWAL');
}

export async function requestWithdrawal({ userId, amount, destinationId, idempotencyKey, ipAddress }) {
  const amountMinor = parseMinorAmount(amount, 'KES');
  if (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120) throw new AppError(400, 'IDEMPOTENCY_REQUIRED', 'Provide an Idempotency-Key header');
  const existing = await Withdrawal.findOne({ idempotencyKey });
  if (existing) {
    if (existing.amountMinor !== amountMinor || String(existing.destinationId) !== String(destinationId)) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'The withdrawal key was already used for a different request');
    return { withdrawal: existing, idempotent: true };
  }

  return withLedgerTransaction(async (session) => {
    const account = await Account.findOne({ userId, kind: 'MERCHANT', status: 'ACTIVE' }).session(session);
    if (!account) throw new AppError(403, 'MERCHANT_ACCOUNT_UNAVAILABLE', 'Your merchant account is unavailable');
    const wallet = await Wallet.findOne({ accountId: account._id, currency: 'KES', status: 'ACTIVE' }).session(session);
    if (!wallet) throw new AppError(409, 'WALLET_UNAVAILABLE', 'Your merchant wallet is unavailable');
    const destination = await PaymentDestination.findOne({ _id: destinationId, accountId: account._id, type: 'MPESA', status: 'APPROVED' }).session(session);
    if (!destination) throw new AppError(400, 'DESTINATION_UNAVAILABLE', 'Select an approved M-Pesa withdrawal destination');
    const reservation = await reserveWalletFunds({ walletId: wallet._id, amountMinor, purpose: 'MERCHANT_WITHDRAWAL', idempotencyKey: `withdrawal:${idempotencyKey}` }, session);
    const [withdrawal] = await Withdrawal.create([{
      reference: reference('VYR-WDR'), merchantAccountId: account._id, destinationId: destination._id, reservationId: reservation._id,
      idempotencyKey, amountMinor, currency: 'KES', status: 'PENDING_REVIEW'
    }], { session });
    const risk = withdrawalRisk(amountMinor);
    if (risk) await RiskEvent.create([{ userId, accountId: account._id, type: risk.type, severity: risk.severity, score: risk.score, details: { withdrawalId: withdrawal._id, amountMinor } }], { session });
    await AuditLog.create([{ actorUserId: userId, action: 'WITHDRAWAL_REQUESTED', targetType: 'Withdrawal', targetId: withdrawal._id, metadata: { amountMinor, destinationId }, ipAddress }], { session });
    return { withdrawal, idempotent: false };
  }).catch(async (error) => {
    if (error?.code === 11000) {
      const committed = await Withdrawal.findOne({ idempotencyKey });
      if (committed) return { withdrawal: committed, idempotent: true };
    }
    throw error;
  });
}

export async function listMerchantWithdrawals(userId) {
  const account = await Account.findOne({ userId, kind: 'MERCHANT' }).select('_id').lean();
  if (!account) return [];
  return Withdrawal.find({ merchantAccountId: account._id }).sort({ createdAt: -1 }).limit(100).populate('destinationId', 'displayName maskedDetails type status');
}

export async function getMerchantWithdrawal({ userId, withdrawalId }) {
  const account = await Account.findOne({ userId, kind: 'MERCHANT' }).select('_id').lean();
  const withdrawal = account ? await Withdrawal.findOne({ _id: withdrawalId, merchantAccountId: account._id }).populate('destinationId', 'displayName maskedDetails type status') : null;
  if (!withdrawal) throw notFound('Withdrawal not found');
  return withdrawal;
}

export async function reviewWithdrawal({ withdrawalId, actorUserId, status, reason }) {
  if (!['APPROVED', 'REJECTED', 'FAILED'].includes(status)) throw new AppError(400, 'INVALID_WITHDRAWAL_STATUS', 'Unsupported withdrawal review status');
  return withLedgerTransaction(async (session) => {
    const withdrawal = await Withdrawal.findById(withdrawalId).session(session);
    if (!withdrawal) throw notFound('Withdrawal not found');
    if (!['PENDING_REVIEW', 'APPROVED', 'PROCESSING'].includes(withdrawal.status)) throw new AppError(409, 'WITHDRAWAL_NOT_REVIEWABLE', 'This withdrawal is no longer reviewable');
    if (status === 'APPROVED' && withdrawal.status !== 'PENDING_REVIEW') throw new AppError(409, 'WITHDRAWAL_INVALID_TRANSITION', 'Only pending withdrawals may be approved');
    if (status === 'REJECTED' || status === 'FAILED') await releaseWalletReservation({ reservationId: withdrawal.reservationId }, session);
    withdrawal.status = status;
    withdrawal.failureCode = status === 'REJECTED' ? 'ADMIN_REJECTED' : status === 'FAILED' ? 'PAYOUT_FAILED' : undefined;
    withdrawal.failureReason = status === 'APPROVED' ? undefined : reason || 'Withdrawal was not completed';
    withdrawal.approvedBy = status === 'APPROVED' ? actorUserId : withdrawal.approvedBy;
    withdrawal.failedAt = status === 'FAILED' ? new Date() : withdrawal.failedAt;
    await withdrawal.save({ session });
    await AuditLog.create([{ actorUserId, action: `WITHDRAWAL_${status}`, targetType: 'Withdrawal', targetId: withdrawal._id, metadata: { reason: reason || null } }], { session });
    return withdrawal;
  });
}

export async function initiateApprovedWithdrawal({ withdrawalId, actorUserId }) {
  const withdrawal = await Withdrawal.findById(withdrawalId);
  if (!withdrawal) throw notFound('Withdrawal not found');
  if (withdrawal.status !== 'APPROVED') throw new AppError(409, 'WITHDRAWAL_NOT_APPROVED', 'Only approved withdrawals may be sent to the payout provider');
  const destination = await PaymentDestination.findById(withdrawal.destinationId).select('+encryptedDetails');
  if (!destination || destination.status !== 'APPROVED') throw new AppError(409, 'DESTINATION_UNAVAILABLE', 'The approved payout destination is unavailable');
  const provider = await requestPayout({ withdrawal, destination });
  withdrawal.status = 'PROCESSING'; withdrawal.provider = 'MPESA_DARAJA';
  withdrawal.providerRequestId = provider.ConversationID || provider.OriginatorConversationID || provider.conversationID;
  withdrawal.providerConversationId = provider.OriginatorConversationID || provider.ConversationID || provider.originatorConversationID;
  await withdrawal.save();
  await AuditLog.create({ actorUserId, action: 'WITHDRAWAL_PROVIDER_INITIATED', targetType: 'Withdrawal', targetId: withdrawal._id, metadata: { provider: 'MPESA_DARAJA', providerRequestId: withdrawal.providerRequestId } });
  return withdrawal;
}

export async function completeWithdrawal({ withdrawalId, actorUserId, providerReference }) {
  if (!providerReference || providerReference.length < 4) throw new AppError(400, 'PROVIDER_REFERENCE_REQUIRED', 'A real payout provider reference is required');
  return withLedgerTransaction(async (session) => {
    const withdrawal = await Withdrawal.findById(withdrawalId).session(session);
    if (!withdrawal) throw notFound('Withdrawal not found');
    if (!['APPROVED', 'PROCESSING'].includes(withdrawal.status)) throw new AppError(409, 'WITHDRAWAL_NOT_COMPLETABLE', 'Only approved or processing withdrawals may be completed');
    await consumeWalletReservation({ reservationId: withdrawal.reservationId }, session);
    withdrawal.status = 'COMPLETED';
    withdrawal.provider = 'APPROVED_PAYOUT_PROVIDER';
    withdrawal.providerReference = providerReference;
    withdrawal.completedAt = new Date();
    await withdrawal.save({ session });
    await AuditLog.create([{ actorUserId, action: 'WITHDRAWAL_COMPLETED', targetType: 'Withdrawal', targetId: withdrawal._id, metadata: { providerReference } }], { session });
    return withdrawal;
  });
}