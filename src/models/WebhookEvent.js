import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  provider: { type: String, required: true, index: true },
  eventId: { type: String, required: true },
  eventType: { type: String, required: true },
  resourceType: { type: String, enum: ['DEPOSIT', 'WITHDRAWAL'], index: true },
  resourceId: { type: mongoose.Schema.Types.ObjectId, index: true },
  signatureVerified: { type: Boolean, default: false },
  payloadHash: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed, select: false },
  status: { type: String, enum: ['RECEIVED', 'PROCESSED', 'REJECTED', 'DUPLICATE'], default: 'RECEIVED', index: true },
  processedAt: Date,
  rejectionReason: String
}, { timestamps: true, collection: 'webhook_events' });

schema.index({ provider: 1, eventId: 1 }, { unique: true });
schema.index({ provider: 1, payloadHash: 1 });
export const WebhookEvent = mongoose.model('WebhookEvent', schema);