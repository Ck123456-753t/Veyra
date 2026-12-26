import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  runDate: { type: Date, required: true, index: true },
  provider: { type: String, required: true },
  status: { type: String, enum: ['RUNNING', 'PASSED', 'MISMATCH', 'FAILED'], default: 'RUNNING', index: true },
  externalDepositsMinor: { type: Number, default: 0 },
  internalCreditsMinor: { type: Number, default: 0 },
  merchantLiabilitiesMinor: { type: Number, default: 0 },
  completedPayoutsMinor: { type: Number, default: 0 },
  mismatchMinor: { type: Number, default: 0 },
  findings: [{ code: String, message: String, details: mongoose.Schema.Types.Mixed }],
  completedAt: Date
}, { timestamps: true, collection: 'reconciliations' });

schema.index({ provider: 1, runDate: 1 }, { unique: true });

export const Reconciliation = mongoose.model('Reconciliation', schema);