import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, default: 'global' },
  nextSequence: { type: Number, min: 0, max: Number.MAX_SAFE_INTEGER, default: 0 }
}, { collection: 'ledger_sequences', timestamps: true });

export const LedgerSequence = mongoose.model('LedgerSequence', schema);