import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', required: true, index: true },
  amountMinor: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  purpose: { type: String, required: true, trim: true, maxlength: 80 },
  idempotencyKey: { type: String, required: true },
  status: { type: String, enum: ['RESERVED', 'CONSUMED', 'RELEASED'], default: 'RESERVED', index: true },
  releasedAt: Date,
  consumedAt: Date
}, { timestamps: true, collection: 'wallet_reservations' });

schema.index({ walletId: 1, idempotencyKey: 1 }, { unique: true });
export const WalletReservation = mongoose.model('WalletReservation', schema);