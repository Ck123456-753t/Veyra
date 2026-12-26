import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { AuditLog } from '../models/AuditLog.js';
import { AppError } from '../utils/errors.js';

const PIN_PATTERN = /^\d{6}$/;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;

export function isValidTransactionPin(pin) {
  return PIN_PATTERN.test(pin || '');
}

function assertPin(pin) {
  if (!isValidTransactionPin(pin)) throw new AppError(400, 'INVALID_TRANSACTION_PIN', 'Transaction PIN must contain exactly six digits');
}

async function loadPinUser(userId) {
  const user = await User.findById(userId).select('+transactionPinHash');
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found');
  return user;
}

export async function setTransactionPin({ userId, pin, ipAddress }) {
  assertPin(pin);
  const user = await loadPinUser(userId);
  user.transactionPinHash = await bcrypt.hash(pin, 12);
  user.transactionPinSetAt = new Date();
  user.transactionPinFailedAttempts = 0;
  user.transactionPinLockedUntil = undefined;
  await user.save();
  await AuditLog.create({ actorUserId: userId, action: 'TRANSACTION_PIN_SET', targetType: 'User', targetId: userId, ipAddress });
}

export async function changeTransactionPin({ userId, currentPin, newPin, ipAddress }) {
  await verifyTransactionPin({ userId, pin: currentPin, action: 'CHANGE_TRANSACTION_PIN' });
  await setTransactionPin({ userId, pin: newPin, ipAddress });
}

export async function verifyTransactionPin({ userId, pin, action = 'TRANSACTION_PIN_VERIFIED' }) {
  const user = await loadPinUser(userId);
  if (!user.transactionPinHash) throw new AppError(409, 'TRANSACTION_PIN_NOT_SET', 'Set a transaction PIN before authorizing financial actions');
  if (user.transactionPinLockedUntil && user.transactionPinLockedUntil > new Date()) throw new AppError(423, 'TRANSACTION_PIN_LOCKED', 'Transaction PIN is temporarily locked');
  const valid = await bcrypt.compare(pin || '', user.transactionPinHash);
  if (!valid) {
    user.transactionPinFailedAttempts += 1;
    if (user.transactionPinFailedAttempts >= MAX_PIN_ATTEMPTS) {
      user.transactionPinLockedUntil = new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000);
      user.transactionPinFailedAttempts = 0;
    }
    await user.save();
    throw new AppError(401, 'INVALID_TRANSACTION_PIN', 'The transaction PIN is incorrect');
  }
  user.transactionPinFailedAttempts = 0;
  user.transactionPinLockedUntil = undefined;
  await user.save();
  await AuditLog.create({ actorUserId: userId, action, targetType: 'User', targetId: userId });
  return true;
}

export async function getSecuritySummary(userId) {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found');
  return {
    phoneVerified: Boolean(user.phoneVerifiedAt),
    emailVerified: Boolean(user.emailVerifiedAt),
    transactionPinSet: Boolean(user.transactionPinSetAt),
    transactionPinLocked: Boolean(user.transactionPinLockedUntil && user.transactionPinLockedUntil > new Date()),
    mfaEnabled: Boolean(user.mfaEnabled),
    mfaEnrolledAt: user.mfaEnrolledAt || null,
    accountStatus: user.status,
    restrictionReason: user.restrictionReason || null
  };
}