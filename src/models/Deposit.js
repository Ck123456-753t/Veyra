import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, index: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  provider: { type: String, enum: ['MPESA_DARAJA'], required: true },
  idempotencyKey: { type: String, unique: true, sparse: true, index: true },
  providerRequestId: { type: String, sparse: true, unique: true, index: true },
  merchantRequestId: String,
  providerReference: { type: String, sparse: true, index: true },
  status: { type: String, enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED'], default: 'PENDING', index: true },
  failureCode: String,
  failureReason: String,
  providerResponse: { type: mongoose.Schema.Types.Mixed, select: false },
  phoneMasked: String,
  ledgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction' },
  expiresAt: Date,
  confirmedAt: Date
}, { timestamps: true, collection: 'deposits' });

schema.index({ userId: 1, createdAt: -1 });
export const Deposit = mongoose.model('Deposit', schema);