import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { registerUser } from '../services/auth-service.js';
import { setTransactionPin } from '../services/security-service.js';
import { createInternalPayment, getPaymentAuthorization, reversePayment } from '../services/payment-service.js';
import { requestWithdrawal, reviewWithdrawal } from '../services/withdrawal-service.js';
import { runWalletReconciliation } from '../services/reconciliation-service.js';
import { getWalletForUser } from '../services/account-service.js';
import { Merchant } from '../models/Merchant.js';
import { Wallet } from '../models/Wallet.js';
import { PaymentDestination } from '../models/PaymentDestination.js';
import { initiateDeposit } from '../integrations/mpesa.js';

const database = `Veyra_acc_${crypto.randomBytes(12).toString('hex')}`;
if (!/^Veyra_acc_[a-f0-9]{24}$/.test(database)) throw new Error('Unsafe acceptance database name');

const customerInput = { fullName: 'Acceptance Customer', phone: `254700${String(Date.now()).slice(-6)}`, email: `acceptance-customer-${Date.now()}@example.invalid`, password: 'Acceptance-Customer-123!', role: 'CUSTOMER' };
const merchantInput = { fullName: 'Acceptance Merchant', phone: `254701${String(Date.now()).slice(-6)}`, email: `acceptance-merchant-${Date.now()}@example.invalid`, password: 'Acceptance-Merchant-123!', role: 'MERCHANT', businessName: 'Acceptance Merchant Ltd', category: 'Retail' };

await mongoose.connect(env.mongoUri, { dbName: database, serverSelectionTimeoutMS: 7000 });
try {
  const customer = await registerUser(customerInput);
  const merchant = await registerUser(merchantInput);
  await Merchant.updateOne({ accountId: merchant.account._id }, { $set: { verificationStatus: 'APPROVED', isLive: true } });
  await setTransactionPin({ userId: customer.user._id, pin: '123456', ipAddress: '127.0.0.1' });

  // This is intentionally a temporary test fixture in the isolated acceptance database.
  await Wallet.updateOne({ _id: customer.wallet._id }, { $set: { availableMinor: 10000 } });

  const payment = await createInternalPayment({ userId: customer.user._id, merchantId: (await Merchant.findOne({ accountId: merchant.account._id }))._id, amountMinor: 1000, description: 'Internal acceptance payment', idempotencyKey: 'acceptance-payment-001' });
  const duplicate = await createInternalPayment({ userId: customer.user._id, merchantId: (await Merchant.findOne({ accountId: merchant.account._id }))._id, amountMinor: 1000, description: 'Internal acceptance payment', idempotencyKey: 'acceptance-payment-001' });
  if (payment.idempotent || !duplicate.idempotent || String(payment.payment._id) !== String(duplicate.payment._id)) throw new Error('Payment idempotency acceptance failed');

  let conflictCode;
  try {
    await createInternalPayment({ userId: customer.user._id, merchantId: merchant.account._id, amountMinor: 1100, description: 'Conflicting acceptance request', idempotencyKey: 'acceptance-payment-001' });
  } catch (error) { conflictCode = error.code; }
  if (conflictCode !== 'IDEMPOTENCY_CONFLICT') throw new Error(`Payment idempotency conflict acceptance failed: ${conflictCode || 'no error'}`);

  const authorization = await getPaymentAuthorization({ paymentId: payment.payment._id, userId: customer.user._id });
  if (!authorization.payment?.authorizedAt || !authorization.payment?.authorizedBy) throw new Error('Payment authorization acceptance failed');
  await reversePayment({ paymentId: payment.payment._id, actorUserId: merchant.user._id, reason: 'Internal acceptance reversal' });

  const merchantDestination = await PaymentDestination.create({ accountId: merchant.account._id, type: 'MPESA', displayName: 'Acceptance destination', maskedDetails: '2547******00', encryptedDetails: 'acceptance-fixture-only', status: 'APPROVED', verifiedAt: new Date(), verifiedBy: merchant.user._id });
  const merchantWallet = await getWalletForUser(merchant.user._id, 'MERCHANT');
  await Wallet.updateOne({ _id: merchantWallet.wallet._id }, { $set: { availableMinor: 8000 } });
  const withdrawal = await requestWithdrawal({ userId: merchant.user._id, amount: '5.00', destinationId: merchantDestination._id, idempotencyKey: 'acceptance-withdrawal-001', ipAddress: '127.0.0.1' });
  const reservedWallet = await Wallet.findById(merchantWallet.wallet._id).lean();
  if (withdrawal.withdrawal.status !== 'PENDING_REVIEW' || reservedWallet.reservedMinor !== 500) throw new Error('Withdrawal reservation acceptance failed');
  const rejected = await reviewWithdrawal({ withdrawalId: withdrawal.withdrawal._id, actorUserId: merchant.user._id, status: 'REJECTED', reason: 'Acceptance rejection release' });
  const releasedWallet = await Wallet.findById(merchantWallet.wallet._id).lean();
  if (rejected.status !== 'REJECTED' || releasedWallet.reservedMinor !== 0 || releasedWallet.availableMinor !== 8000) throw new Error('Withdrawal reservation release acceptance failed');

  const reconciliation = await runWalletReconciliation({ provider: 'INTERNAL_ACCEPTANCE', runDate: new Date() });
  if (reconciliation.reconciliation.status !== 'MISMATCH') throw new Error('Synthetic acceptance fixture should be detected by reconciliation');

  let mpesaCode;
  try { await initiateDeposit(); } catch (error) { mpesaCode = error.code; }
  if (mpesaCode !== 'MPESA_DISABLED') throw new Error(`M-Pesa fail-closed acceptance failed: ${mpesaCode || 'no error'}`);

  console.log(JSON.stringify({ status: 'passed', database, checks: { registration: true, merchantApproval: true, transactionPin: true, payment: true, paymentIdempotency: true, authorization: true, reversal: true, withdrawalReservation: true, withdrawalRelease: true, reconciliationDetectedSyntheticMismatch: true, mpesaDisabled: true }, note: 'Temporary fixture database is dropped after this run.' }, null, 2));
} finally {
  await mongoose.connection.db.dropDatabase().catch(() => {});
  await mongoose.disconnect();
}