import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: 'Account', index: true },
  type: { type: String, required: true, index: true },
  severity: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], required: true, index: true },
  score: { type: Number, min: 0, max: 100 },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ['OPEN', 'REVIEWING', 'DISMISSED', 'ESCALATED', 'RESOLVED'], default: 'OPEN', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date
}, { timestamps: true, collection: 'risk_events' });

export const RiskEvent = mongoose.model('RiskEvent', schema);