import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  provider: { type: String, enum: ['MPESA_DARAJA'], required: true },
  type: { type: String, enum: ['MOBILE_MONEY'], required: true },
  maskedDetails: { type: String, required: true },
  status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE', index: true }
}, { timestamps: true, collection: 'payment_methods' });

export const PaymentMethod = mongoose.model('PaymentMethod', schema);