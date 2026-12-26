import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  channel: { type: String, enum: ['PHONE', 'EMAIL'], required: true },
  destination: { type: String, required: true },
  codeHash: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  consumedAt: Date,
  attempts: { type: Number, default: 0, min: 0 },
  requestedIp: String
}, { timestamps: true, collection: 'verification_tokens' });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ userId: 1, channel: 1, consumedAt: 1 });
export const VerificationToken = mongoose.model('VerificationToken', schema);