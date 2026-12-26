import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', unique: true, sparse: true },
  accountReference: { type: String, required: true, unique: true, index: true },
  currency: { type: String, enum: ['KES'], default: 'KES' },
  accountType: { type: String, enum: ['WALLET', 'PROVIDER_SETTLEMENT', 'PROVIDER_PAYOUT'], default: 'WALLET', index: true },
  provider: { type: String, index: true },
  purpose: { type: String, index: true },
  status: { type: String, enum: ['ACTIVE', 'RESTRICTED', 'CLOSED'], default: 'ACTIVE', index: true }
}, { timestamps: true, collection: 'ledger_accounts' });

export const LedgerAccount = mongoose.model('LedgerAccount', schema);