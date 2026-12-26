import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  customerAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, index: true },
  merchantAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, index: true },
  ledgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true, unique: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  description: { type: String, trim: true, maxlength: 240 },
  status: { type: String, enum: ['SUCCEEDED', 'REVERSED'], default: 'SUCCEEDED', index: true },
  authorizationMethod: { type: String, enum: ['TRANSACTION_PIN'], default: 'TRANSACTION_PIN' },
  authorizedAt: Date,
  authorizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reversedAt: Date
}, { timestamps: true, collection: 'transactions' });

paymentSchema.index({ customerAccountId: 1, createdAt: -1 });
paymentSchema.index({ merchantAccountId: 1, createdAt: -1 });
export const Payment = mongoose.model('Payment', paymentSchema);