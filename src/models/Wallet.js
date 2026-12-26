import mongoose from 'mongoose';

const walletSchema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, unique: true, index: true },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  availableMinor: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  reservedMinor: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  pendingMinor: { type: Number, required: true, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 },
  status: { type: String, enum: ['ACTIVE', 'RESTRICTED'], default: 'ACTIVE' }
}, { timestamps: true, collection: 'wallets' });

export const Wallet = mongoose.model('Wallet', walletSchema);