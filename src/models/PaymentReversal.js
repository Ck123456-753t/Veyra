import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true, unique: true, index: true },
  originalLedgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true },
  reversalLedgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true, unique: true },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
}, { collection: 'payment_reversals' });

export const PaymentReversal = mongoose.model('PaymentReversal', schema);