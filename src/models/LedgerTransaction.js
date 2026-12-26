import mongoose from 'mongoose';

const ledgerTransactionSchema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  type: { type: String, enum: ['INTERNAL_PAYMENT', 'DEPOSIT', 'WITHDRAWAL', 'REVERSAL', 'PROVIDER_SETTLEMENT', 'PAYOUT'], required: true },
  status: { type: String, enum: ['POSTED', 'PENDING'], required: true, default: 'POSTED' },
  amountMinor: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
  debitMinor: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
  creditMinor: { type: Number, required: true, min: 1, max: Number.MAX_SAFE_INTEGER },
  currency: { type: String, enum: ['KES'], required: true },
  idempotencyKey: { type: String },
  requestHash: String,
  reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'LedgerTransaction' },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  postedAt: { type: Date, default: Date.now }
}, { timestamps: true, collection: 'ledger_transactions' });

ledgerTransactionSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
ledgerTransactionSchema.index({ reversalOf: 1 }, { unique: true, sparse: true });
export const LedgerTransaction = mongoose.model('LedgerTransaction', ledgerTransactionSchema);