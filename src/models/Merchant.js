import mongoose from 'mongoose';

const merchantSchema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', required: true, unique: true, index: true },
  businessName: { type: String, required: true, trim: true, maxlength: 160 },
  tradingName: { type: String, trim: true, maxlength: 160 },
  category: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, trim: true, maxlength: 500 },
  verificationStatus: { type: String, enum: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'], default: 'DRAFT', index: true },
  isLive: { type: Boolean, default: false, index: true }
}, { timestamps: true, collection: 'merchants' });

merchantSchema.index({ businessName: 'text', tradingName: 'text', category: 'text' });
export const Merchant = mongoose.model('Merchant', merchantSchema);