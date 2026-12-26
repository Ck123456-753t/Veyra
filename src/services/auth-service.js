import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { Merchant } from '../models/Merchant.js';
import { ensureMerchantPaymentNumber } from './merchant-number-service.js';
import mongoose from 'mongoose';
import { createAccountAndWallet } from './account-service.js';
import { hashToken, randomNumericCode, randomToken } from '../utils/ids.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { VerificationToken } from '../models/VerificationToken.js';
import { AuditLog } from '../models/AuditLog.js';
import { decryptSecret, encryptSecret, generateBase32Secret, totpUri, verifyTotp } from '../utils/security.js';

export async function registerUser({ fullName, phone, email, password, role = 'CUSTOMER', businessName, category }) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const [user] = await User.create([{
        fullName, phone, email: email || undefined, role,
        passwordHash: await bcrypt.hash(password, 12),
        termsAcceptedAt: new Date()
      }], { session });
      const { account, wallet } = await createAccountAndWallet({ userId: user._id, kind: role === 'MERCHANT' ? 'MERCHANT' : 'CUSTOMER' }, session);
      let merchant;
      if (role === 'MERCHANT') {
        [merchant] = await Merchant.create([{
          accountId: account._id,
          businessName,
          category,
          verificationStatus: 'SUBMITTED',
          isLive: false
        }], { session });
        await ensureMerchantPaymentNumber(merchant, { session });
      }
      result = { user, account, wallet, merchant };
    });
    return result;
  } catch (error) {
    if (error?.code === 11000) throw new AppError(409, 'DUPLICATE_ACCOUNT', 'An account with that phone or email already exists');
    throw error;
  } finally { await session.endSession(); }
}

export async function authenticate({ identifier, password, mfaCode, ipAddress, userAgent, deviceLabel }) {
  const user = await User.findOne({ $or: [{ phone: identifier }, { email: identifier.toLowerCase() }] }).select('+passwordHash +mfaSecretEncrypted');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone/email or password');
  if (user.status !== 'ACTIVE') throw new AppError(403, 'ACCOUNT_UNAVAILABLE', 'This account is not currently active');
  if (user.mfaEnabled) {
    if (!mfaCode || !user.mfaSecretEncrypted || !verifyTotp(decryptSecret(user.mfaSecretEncrypted), mfaCode)) throw new AppError(401, 'MFA_REQUIRED', 'A valid administrator MFA code is required');
  }
  const rawToken = randomToken();
  const expiresAt = new Date(Date.now() + env.sessionTtlDays * 24 * 60 * 60 * 1000);
  const session = await Session.create({ userId: user._id, tokenHash: hashToken(rawToken), expiresAt, ipAddress, userAgent, deviceLabel });
  user.lastLoginAt = new Date();
  await user.save();
  return { user, rawToken, session };
}

export async function requestPasswordReset({ identifier, requestedIp }) {
  const user = await User.findOne({ $or: [{ phone: identifier }, { email: identifier.toLowerCase() }] });
  if (!user) return { accepted: true, deliveryStatus: 'NOT_CONFIGURED' };
  const rawToken = randomToken(32);
  await PasswordResetToken.create({ userId: user._id, tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + 30 * 60 * 1000), requestedIp });
  return { accepted: true, deliveryStatus: 'NOT_CONFIGURED', rawToken, userId: user._id };
}

export async function resetPassword({ token, password, requestedIp }) {
  const resetToken = await PasswordResetToken.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() }, usedAt: null });
  if (!resetToken) throw new AppError(400, 'INVALID_RESET_TOKEN', 'The password reset token is invalid or expired');
  const user = await User.findById(resetToken.userId);
  if (!user) throw new AppError(400, 'INVALID_RESET_TOKEN', 'The password reset token is invalid or expired');
  user.passwordHash = await bcrypt.hash(password, 12);
  await user.save();
  resetToken.usedAt = new Date();
  await resetToken.save();
  await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  await AuditLog.create({ actorUserId: user._id, action: 'PASSWORD_RESET', targetType: 'User', targetId: user._id, metadata: { requestedIp } });
  return user;
}

export async function requestContactVerification({ userId, channel, requestedIp }) {
  const user = await User.findById(userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Account not found');
  const destination = channel === 'PHONE' ? user.phone : user.email;
  if (!destination) throw new AppError(400, 'CONTACT_UNAVAILABLE', `No ${channel.toLowerCase()} contact is configured`);
  const code = randomNumericCode(6);
  await VerificationToken.create({ userId, channel, destination, codeHash: hashToken(code), expiresAt: new Date(Date.now() + 10 * 60 * 1000), requestedIp });
  return { accepted: true, deliveryStatus: 'NOT_CONFIGURED' };
}

export async function verifyContact({ userId, channel, code }) {
  const token = await VerificationToken.findOne({ userId, channel, consumedAt: null, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
  if (!token || token.attempts >= 5) throw new AppError(400, 'INVALID_VERIFICATION_CODE', 'The verification code is invalid or expired');
  token.attempts += 1;
  if (token.codeHash !== hashToken(code)) {
    await token.save();
    throw new AppError(400, 'INVALID_VERIFICATION_CODE', 'The verification code is invalid or expired');
  }
  token.consumedAt = new Date();
  await token.save();
  const field = channel === 'PHONE' ? 'phoneVerifiedAt' : 'emailVerifiedAt';
  await User.updateOne({ _id: userId }, { $set: { [field]: new Date() } });
  await AuditLog.create({ actorUserId: userId, action: `${channel}_VERIFIED`, targetType: 'User', targetId: userId });
  return true;
}

export async function enrollMfa({ userId }) {
  const user = await User.findById(userId).select('+mfaPendingSecretEncrypted');
  if (!user || !['FOUNDER', 'ADMINISTRATOR'].includes(user.role)) throw new AppError(403, 'ADMIN_ONLY', 'MFA enrollment is only available to administrators');
  const secret = generateBase32Secret();
  user.mfaPendingSecretEncrypted = encryptSecret(secret);
  await user.save();
  return { secret, uri: totpUri(secret, user.email || user.phone) };
}

export async function confirmMfa({ userId, code, ipAddress }) {
  const user = await User.findById(userId).select('+mfaPendingSecretEncrypted');
  if (!user?.mfaPendingSecretEncrypted) throw new AppError(400, 'MFA_NOT_STARTED', 'Start MFA enrollment first');
  const secret = decryptSecret(user.mfaPendingSecretEncrypted);
  if (!verifyTotp(secret, code)) throw new AppError(400, 'INVALID_MFA_CODE', 'The MFA code is invalid');
  user.mfaSecretEncrypted = user.mfaPendingSecretEncrypted;
  user.mfaPendingSecretEncrypted = undefined;
  user.mfaEnabled = true;
  user.mfaEnrolledAt = new Date();
  await user.save();
  await AuditLog.create({ actorUserId: userId, action: 'MFA_ENABLED', targetType: 'User', targetId: userId, ipAddress });
  return true;
}

export async function disableMfa({ userId, code, password, ipAddress }) {
  const user = await User.findById(userId).select('+mfaSecretEncrypted +passwordHash');
  if (!user?.mfaEnabled || !user.mfaSecretEncrypted) throw new AppError(400, 'MFA_NOT_ENABLED', 'MFA is not enabled');
  if (!(await bcrypt.compare(password, user.passwordHash)) || !verifyTotp(decryptSecret(user.mfaSecretEncrypted), code)) throw new AppError(401, 'MFA_CONFIRMATION_FAILED', 'Password and MFA code are required');
  user.mfaEnabled = false;
  user.mfaSecretEncrypted = undefined;
  user.mfaEnrolledAt = undefined;
  await user.save();
  await AuditLog.create({ actorUserId: userId, action: 'MFA_DISABLED', targetType: 'User', targetId: userId, ipAddress });
}