import mongoose from 'mongoose';

const accountSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['CUSTOMER', 'MERCHANT'], required: true },
  reference: { type: String, required: true, unique: true, index: true },
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'], default: 'ACTIVE', index: true },
  currency: { type: String, enum: ['KES'], default: 'KES' }
}, { timestamps: true, collection: 'accounts' });

accountSchema.index({ userId: 1, kind: 1 }, { unique: true });
export const Account = mongoose.model('Account', accountSchema);