import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Account } from '../models/Account.js';
import { Wallet } from '../models/Wallet.js';
import { Merchant } from '../models/Merchant.js';
import { Payment } from '../models/Payment.js';
import { IdempotencyKey } from '../models/IdempotencyKey.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { AuditLog } from '../models/AuditLog.js';
import { PaymentReversal } from '../models/PaymentReversal.js';
import { RiskEvent } from '../models/RiskEvent.js';
import { env } from '../config/env.js';
import { postBalancedJournal, withLedgerTransaction } from './wallet-engine.js';
import { AppError, notFound } from '../utils/errors.js';
import { classifyHighValueRisk } from '../utils/risk.js';

function requestHash(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function existingIdempotentPayment(userId, key, hash) {
  const record = await IdempotencyKey.findOne({ userId, key });
  if (!record) return null;
  if (record.requestHash !== hash) throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'The idempotency key was already used for a different request');
  const payment = await Payment.findById(record.resourceId);
  if (!payment) throw new AppError(409, 'IDEMPOTENCY_INCOMPLETE', 'The previous payment is still being reconciled');
  return payment;
}

export async function createInternalPayment({ userId, merchantId, amountMinor, currency = 'KES', description, idempotencyKey }) {
  if (!idempotencyKey || idempotencyKey.length < 12 || idempotencyKey.length > 120) throw new AppError(400, 'IDEMPOTENCY_REQUIRED', 'Provide an Idempotency-Key header');
  const payload = { merchantId, amountMinor, currency, description: description || '' };
  const hash = requestHash(payload);
  const previous = await existingIdempotentPayment(userId, idempotencyKey, hash);
  if (previous) return { payment: previous, idempotent: true };

  const customerAccount = await Account.findOne({ userId, kind: 'CUSTOMER', status: 'ACTIVE' });
  if (!customerAccount) throw new AppError(403, 'CUSTOMER_ACCOUNT_UNAVAILABLE', 'Your customer wallet is unavailable');
  const merchant = await Merchant.findOne({ _id: merchantId, verificationStatus: 'APPROVED', isLive: true });
  if (!merchant) throw new AppError(404, 'MERCHANT_UNAVAILABLE', 'This merchant is not currently accepting payments');
  const merchantAccount = await Account.findOne({ _id: merchant.accountId, kind: 'MERCHANT', status: 'ACTIVE' });
  if (!merchantAccount) throw new AppError(404, 'MERCHANT_UNAVAILABLE', 'This merchant account is unavailable');
  if (customerAccount._id.equals(merchantAccount._id)) throw new AppError(400, 'INVALID_RECIPIENT', 'A merchant cannot pay itself');

  const paymentId = new mongoose.Types.ObjectId();
  try {
    const result = await withLedgerTransaction(async (session) => {
      try {
        await IdempotencyKey.create([{ userId, key: idempotencyKey, requestHash: hash, resourceType: 'PAYMENT', resourceId: paymentId }], { session });
      } catch (error) {
        if (error?.code !== 11000) throw error;
        throw new AppError(409, 'IDEMPOTENCY_RACE', 'A matching payment request is already processing');
      }
      const currentMerchant = await Merchant.findOne({ _id: merchantId, verificationStatus: 'APPROVED', isLive: true }).session(session);
      const currentCustomerAccount = await Account.findOne({ _id: customerAccount._id, userId, kind: 'CUSTOMER', status: 'ACTIVE' }).session(session);
      const currentMerchantAccount = currentMerchant ? await Account.findOne({ _id: currentMerchant.accountId, kind: 'MERCHANT', status: 'ACTIVE' }).session(session) : null;
      if (!currentCustomerAccount || !currentMerchantAccount) throw new AppError(409, 'ACCOUNT_UNAVAILABLE', 'One of the payment accounts is no longer eligible');
      const customerWallet = await Wallet.findOne({ accountId: currentCustomerAccount._id, status: 'ACTIVE', currency }).session(session);
      const merchantWallet = await Wallet.findOne({ accountId: currentMerchantAccount._id, status: 'ACTIVE', currency }).session(session);
      if (!customerWallet || !merchantWallet) throw new AppError(409, 'WALLET_UNAVAILABLE', 'One of the payment wallets is unavailable');
      const journal = await postBalancedJournal({
        type: 'INTERNAL_PAYMENT', amountMinor, currency, idempotencyKey: `${userId}:${idempotencyKey}`, metadata: { customerAccountId: currentCustomerAccount._id, merchantAccountId: currentMerchantAccount._id },
        entries: [{ walletId: customerWallet._id, side: 'DEBIT', amountMinor }, { walletId: merchantWallet._id, side: 'CREDIT', amountMinor }]
      }, session);
      if (journal.idempotent) return { payment: await Payment.findOne({ ledgerTransactionId: journal.ledgerTransaction._id }).session(session), idempotent: true };
      const [payment] = await Payment.create([{
        _id: paymentId, reference: journal.ledgerTransaction.reference, customerAccountId: currentCustomerAccount._id,
        merchantAccountId: currentMerchantAccount._id, ledgerTransactionId: journal.ledgerTransaction._id, amountMinor, currency, description,
        authorizationMethod: 'TRANSACTION_PIN', authorizedAt: new Date(), authorizedBy: userId
      }], { session });
      const customer = await User.findById(userId).session(session);
      const merchantOwner = await User.findById(currentMerchantAccount.userId).session(session);
      await Notification.insertMany([
        { userId: customer._id, type: 'PAYMENT_SUCCESS', title: 'Payment successful', message: `Payment ${payment.reference} was sent successfully.` },
        { userId: merchantOwner._id, type: 'PAYMENT_RECEIVED', title: 'Payment received', message: `You received a payment of ${amountMinor} cents.` }
      ], { session });
      const risk = classifyHighValueRisk(amountMinor, env.highValueRiskThresholdMinor, 'HIGH_VALUE_PAYMENT');
      if (risk) await RiskEvent.create([{ userId, accountId: currentCustomerAccount._id, type: risk.type, severity: risk.severity, score: risk.score, details: { paymentId: payment._id, amountMinor, merchantAccountId: currentMerchantAccount._id } }], { session });
      return { payment, idempotent: false };
    });
    return result;
  } catch (error) {
    if (error?.code === 'IDEMPOTENCY_RACE') {
      const committed = await existingIdempotentPayment(userId, idempotencyKey, hash);
      if (committed) return { payment: committed, idempotent: true };
    }
    throw error;
  }
}

export async function getPaymentAuthorization({ paymentId, userId }) {
  const payment = await Payment.findById(paymentId).lean();
  if (!payment || !payment.customerAccountId) throw notFound('Payment not found');
  const account = await Account.findOne({ userId, kind: 'CUSTOMER' }).select('_id').lean();
  if (!account || String(payment.customerAccountId) !== String(account._id)) throw notFound('Payment not found');
  if (payment.status === 'REVERSED') throw new AppError(409, 'PAYMENT_REVERSED', 'A reversed payment cannot be authorized');
  if (!payment.authorizedAt || !payment.authorizedBy) throw new AppError(409, 'LEGACY_AUTHORIZATION_UNAVAILABLE', 'This completed payment has no authorization receipt; it must be reviewed manually');
  return { payment, idempotent: true };
}

export async function reversePayment({ paymentId, actorUserId, reason }) {
  return withLedgerTransaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment) throw notFound('Payment not found');
    if (payment.status === 'REVERSED') throw new AppError(409, 'ALREADY_REVERSED', 'This payment has already been reversed');
    if (await PaymentReversal.findOne({ paymentId: payment._id }).session(session)) throw new AppError(409, 'ALREADY_REVERSED', 'This payment has already been reversed');
    const customerAccount = await Account.findById(payment.customerAccountId).session(session);
    const merchantAccount = await Account.findById(payment.merchantAccountId).session(session);
    if (!customerAccount || !merchantAccount) throw new AppError(409, 'REVERSAL_FAILED', 'Payment accounts are unavailable for this reversal');
    const customerWallet = await Wallet.findOne({ accountId: customerAccount._id, status: 'ACTIVE', currency: payment.currency }).session(session);
    const merchantWallet = await Wallet.findOne({ accountId: merchantAccount._id, status: 'ACTIVE', currency: payment.currency }).session(session);
    if (!customerWallet || !merchantWallet) throw new AppError(409, 'REVERSAL_FAILED', 'Wallets are unavailable for this reversal');
    const journal = await postBalancedJournal({
      type: 'REVERSAL', amountMinor: payment.amountMinor, currency: payment.currency, idempotencyKey: `reversal:${payment._id}`, reversalOf: payment.ledgerTransactionId,
      metadata: { reason, actorUserId, reversalOf: payment.ledgerTransactionId }, entries: [{ walletId: customerWallet._id, side: 'CREDIT', amountMinor: payment.amountMinor }, { walletId: merchantWallet._id, side: 'DEBIT', amountMinor: payment.amountMinor }]
    }, session);
    payment.status = 'REVERSED'; payment.reversedAt = new Date();
    await payment.save({ session });
    await PaymentReversal.create([{ paymentId: payment._id, originalLedgerTransactionId: payment.ledgerTransactionId, reversalLedgerTransactionId: journal.ledgerTransaction._id, reason, actorUserId }], { session });
    await AuditLog.create([{ actorUserId, action: 'PAYMENT_REVERSED', targetType: 'Payment', targetId: payment._id, metadata: { reason, reversalReference: journal.ledgerTransaction.reference } }], { session });
    return journal.ledgerTransaction;
  });
}