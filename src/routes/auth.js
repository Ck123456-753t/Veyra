import { Router } from 'express';
import { z } from 'zod';
import { authenticate, registerUser, requestPasswordReset, resetPassword, requestContactVerification, verifyContact, enrollMfa, confirmMfa, disableMfa } from '../services/auth-service.js';
import { changeTransactionPin, getSecuritySummary, setTransactionPin, verifyTransactionPin } from '../services/security-service.js';
import { requireAuth } from '../middleware/require-auth.js';
import { Session } from '../models/Session.js';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';

const router = Router();
const password = z.string().min(10).max(128);
const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.string().email().optional().or(z.literal('')),
  password,
  termsAccepted: z.literal(true),
  role: z.enum(['CUSTOMER', 'MERCHANT']).default('CUSTOMER'),
  businessName: z.string().trim().min(2).max(160).optional(),
  category: z.string().trim().min(2).max(80).optional()
}).superRefine((value, ctx) => {
  if (value.role === 'MERCHANT' && !value.businessName) ctx.addIssue({ code: 'custom', path: ['businessName'], message: 'Business name is required for merchants' });
  if (value.role === 'MERCHANT' && !value.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Business category is required for merchants' });
});
const loginSchema = z.object({ identifier: z.string().trim().min(3), password, mfaCode: z.string().regex(/^\d{6}$/).optional(), deviceLabel: z.string().trim().max(120).optional() });
const resetRequestSchema = z.object({ identifier: z.string().trim().min(3) });
const resetSchema = z.object({ token: z.string().min(32).max(128), password });
const contactRequestSchema = z.object({ channel: z.enum(['PHONE', 'EMAIL']) });
const contactVerifySchema = z.object({ channel: z.enum(['PHONE', 'EMAIL']), code: z.string().regex(/^\d{6}$/) });
const pinSchema = z.object({ pin: z.string().regex(/^\d{6}$/) });
const changePinSchema = z.object({ currentPin: z.string().regex(/^\d{6}$/), newPin: z.string().regex(/^\d{6}$/) });
const mfaCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

function setSessionCookie(res, token) {
  res.cookie(env.sessionCookieName, token, {
    httpOnly: true, secure: env.isProduction, sameSite: 'lax',
    maxAge: env.sessionTtlDays * 24 * 60 * 60 * 1000, path: '/'
  });
}

router.post('/register', validate(registerSchema), async (req, res) => {
  const result = await registerUser(req.body);
  const auth = await authenticate({ ...req.body, ipAddress: req.ip, userAgent: req.get('user-agent'), deviceLabel: req.body.deviceLabel || req.get('user-agent')?.slice(0, 120) });
  setSessionCookie(res, auth.rawToken);
  res.status(201).json({ user: publicUser(auth.user), account: publicAccount(result.account) });
});

router.post('/login', validate(loginSchema), async (req, res) => {
  const auth = await authenticate({ ...req.body, ipAddress: req.ip, userAgent: req.get('user-agent'), deviceLabel: req.body.deviceLabel || req.get('user-agent')?.slice(0, 120) });
  setSessionCookie(res, auth.rawToken);
  res.json({ user: publicUser(auth.user) });
});

router.post('/forgot-password', validate(resetRequestSchema), async (req, res) => {
  const result = await requestPasswordReset({ identifier: req.body.identifier, requestedIp: req.ip });
  res.status(202).json({ accepted: result.accepted, deliveryStatus: result.deliveryStatus, message: 'If the account exists, recovery instructions will be sent through a configured provider.' });
});

router.post('/reset-password', validate(resetSchema), async (req, res) => {
  await resetPassword({ token: req.body.token, password: req.body.password, requestedIp: req.ip });
  res.status(204).send();
});

router.post('/contact/request', requireAuth, validate(contactRequestSchema), async (req, res) => {
  const result = await requestContactVerification({ userId: req.user._id, channel: req.body.channel, requestedIp: req.ip });
  res.status(202).json(result);
});

router.post('/contact/verify', requireAuth, validate(contactVerifySchema), async (req, res) => {
  await verifyContact({ userId: req.user._id, channel: req.body.channel, code: req.body.code });
  res.status(204).send();
});

router.get('/security', requireAuth, async (req, res) => res.json({ security: await getSecuritySummary(req.user._id) }));

router.post('/transaction-pin', requireAuth, validate(pinSchema), async (req, res) => {
  await setTransactionPin({ userId: req.user._id, pin: req.body.pin, ipAddress: req.ip });
  res.status(204).send();
});

router.patch('/transaction-pin', requireAuth, validate(changePinSchema), async (req, res) => {
  await changeTransactionPin({ userId: req.user._id, currentPin: req.body.currentPin, newPin: req.body.newPin, ipAddress: req.ip });
  res.status(204).send();
});

router.post('/transaction-pin/verify', requireAuth, validate(pinSchema), async (req, res) => {
  await verifyTransactionPin({ userId: req.user._id, pin: req.body.pin });
  res.status(204).send();
});

router.post('/mfa/enroll', requireAuth, async (req, res) => res.json(await enrollMfa({ userId: req.user._id })));
router.post('/mfa/confirm', requireAuth, validate(mfaCodeSchema), async (req, res) => { await confirmMfa({ userId: req.user._id, code: req.body.code, ipAddress: req.ip }); res.status(204).send(); });
router.post('/mfa/disable', requireAuth, validate(z.object({ code: z.string().regex(/^\d{6}$/), password })), async (req, res) => { await disableMfa({ userId: req.user._id, code: req.body.code, password: req.body.password, ipAddress: req.ip }); res.status(204).send(); });

router.get('/sessions', requireAuth, async (req, res) => {
  const sessions = await Session.find({ userId: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).select('createdAt lastSeenAt expiresAt ipAddress userAgent deviceLabel').sort({ lastSeenAt: -1 });
  res.json({ sessions: sessions.map((session) => ({ ...session.toObject(), current: session._id.equals(req.session._id) })) });
});

router.delete('/sessions/:id', requireAuth, async (req, res) => {
  const session = await Session.findOne({ _id: req.params.id, userId: req.user._id, revokedAt: null });
  if (!session) return res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Session not found' } });
  session.revokedAt = new Date();
  await session.save();
  if (session._id.equals(req.session._id)) res.clearCookie(env.sessionCookieName, { httpOnly: true, secure: env.isProduction, sameSite: 'lax', path: '/' });
  res.status(204).send();
});

router.post('/sessions/revoke-all', requireAuth, async (req, res) => {
  await Session.updateMany({ userId: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.clearCookie(env.sessionCookieName, { httpOnly: true, secure: env.isProduction, sameSite: 'lax', path: '/' });
  res.status(204).send();
});

router.post('/logout', requireAuth, async (req, res) => {
  req.session.revokedAt = new Date();
  await req.session.save();
  res.clearCookie(env.sessionCookieName, { httpOnly: true, secure: env.isProduction, sameSite: 'lax', path: '/' });
  res.status(204).send();
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

function publicUser(user) {
  return { id: user._id, fullName: user.fullName, phone: user.phone, email: user.email, role: user.role, status: user.status, mfaEnabled: Boolean(user.mfaEnabled), phoneVerified: Boolean(user.phoneVerifiedAt), emailVerified: Boolean(user.emailVerifiedAt) };
}
function publicAccount(account) { return { id: account._id, reference: account.reference, kind: account.kind, currency: account.currency, status: account.status }; }

export default router;