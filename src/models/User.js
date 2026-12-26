import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  phone: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['CUSTOMER', 'MERCHANT', 'FOUNDER', 'ADMINISTRATOR'], default: 'CUSTOMER', index: true },
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'], default: 'ACTIVE', index: true },
  termsAcceptedAt: { type: Date, required: true },
  lastLoginAt: Date,
  phoneVerifiedAt: Date,
  emailVerifiedAt: Date,
  transactionPinHash: { type: String, select: false },
  transactionPinSetAt: Date,
  transactionPinFailedAttempts: { type: Number, default: 0, min: 0 },
  transactionPinLockedUntil: Date,
  mfaEnabled: { type: Boolean, default: false, index: true },
  mfaSecretEncrypted: { type: String, select: false },
  mfaPendingSecretEncrypted: { type: String, select: false },
  mfaEnrolledAt: Date,
  restrictionReason: String,
  restrictedAt: Date,
  restrictedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true, collection: 'users' });

userSchema.index({ phone: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true, sparse: true });
export const User = mongoose.model('User', userSchema);