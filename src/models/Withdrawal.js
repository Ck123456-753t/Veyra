import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  merchantAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, index: true },
  destinationId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentDestination', required: true },
  reservationId: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletReservation', required: true, unique: true },
  idempotencyKey: { type: String, required: true, unique: true, index: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  status: { type: String, enum: ['REQUESTED', 'PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED', 'CANCELLED'], default: 'REQUESTED', index: true },
  provider: String,
  providerRequestId: { type: String, sparse: true, unique: true, index: true },
  providerConversationId: { type: String, sparse: true, unique: true, index: true },
  providerResultCode: String,
  ledgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction', unique: true, sparse: true },
  providerReference: { type: String, sparse: true, index: true },
  failureCode: String,
  failureReason: String,
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  completedAt: Date,
  failedAt: Date
}, { timestamps: true, collection: 'withdrawals' });

schema.index({ merchantAccountId: 1, createdAt: -1 });
export const Withdrawal = mongoose.model('Withdrawal', schema);