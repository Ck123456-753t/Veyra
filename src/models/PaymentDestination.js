import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, index: true },
  type: { type: String, enum: ['MPESA', 'BANK'], required: true },
  displayName: { type: String, required: true, trim: true, maxlength: 120 },
  maskedDetails: { type: String, required: true, maxlength: 120 },
  encryptedDetails: { type: String, required: true, select: false },
  status: { type: String, enum: ['PENDING_VERIFICATION', 'APPROVED', 'DISABLED'], default: 'PENDING_VERIFICATION', index: true },
  verifiedAt: Date,
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true, collection: 'payment_destinations' });

schema.index({ accountId: 1, status: 1 });
export const PaymentDestination = mongoose.model('PaymentDestination', schema);