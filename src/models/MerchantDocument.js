import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  merchantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Merchant', required: true, index: true },
  documentType: { type: String, required: true, maxlength: 80 },
  objectKey: { type: String, required: true },
  sha256: { type: String, required: true },
  status: { type: String, enum: ['UPLOADED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED'], default: 'UPLOADED', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  rejectionReason: String
}, { timestamps: true, collection: 'merchant_documents' });

export const MerchantDocument = mongoose.model('MerchantDocument', schema);