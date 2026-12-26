import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  channel: { type: String, enum: ['IN_APP', 'SMS', 'EMAIL'], default: 'IN_APP', index: true },
  deliveryStatus: { type: String, enum: ['PENDING', 'SENT', 'DELIVERED', 'FAILED', 'NOT_CONFIGURED'], default: 'PENDING', index: true },
  providerMessageId: String,
  failureCode: String,
  deliveredAt: Date,
  readAt: Date
}, { timestamps: true, collection: 'notifications' });

export const Notification = mongoose.model('Notification', notificationSchema);