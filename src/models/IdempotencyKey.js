import mongoose from 'mongoose';

const idempotencySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true },
  requestHash: { type: String, required: true },
  resourceType: { type: String, required: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 }
}, { collection: 'idempotency_keys' });

idempotencySchema.index({ userId: 1, key: 1 }, { unique: true });
export const IdempotencyKey = mongoose.model('IdempotencyKey', idempotencySchema);