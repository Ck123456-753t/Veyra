import mongoose from 'mongoose';

const ledgerEntrySchema = new mongoose.Schema({
  ledgerTransactionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction', required: true, index: true },
  ledgerAccountId: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerAccount', required: true, index: true },
  walletId: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', index: true },
  side: { type: String, enum: ['DEBIT', 'CREDIT'], required: true },
  amountMinor: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
  sequence: { type: Number, required: true, min: 1, unique: true, index: true },
  currency: { type: String, enum: ['KES'], required: true },
  bucket: { type: String, enum: ['available', 'reserved', 'pending'], default: 'available' }
}, { timestamps: true, collection: 'ledger_entries' });

ledgerEntrySchema.index({ ledgerTransactionId: 1, walletId: 1 }, { unique: true });
export const LedgerEntry = mongoose.model('LedgerEntry', ledgerEntrySchema);