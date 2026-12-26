import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  category: { type: String, enum: ['COMPLAINT', 'INCORRECT_PAYMENT', 'UNAUTHORIZED_ACTIVITY', 'MISSING_DEPOSIT', 'GENERAL'], required: true },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 4000 },
  status: { type: String, enum: ['OPEN', 'IN_REVIEW', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED'], default: 'OPEN', index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  resolution: String,
  resolvedAt: Date
}, { timestamps: true, collection: 'support_tickets' });

schema.index({ userId: 1, createdAt: -1 });
export const SupportTicket = mongoose.model('SupportTicket', schema);