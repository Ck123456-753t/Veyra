import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { Account } from '../models/Account.js';
import { env } from '../config/env.js';
import { hashToken } from '../utils/ids.js';
import { unauthorized, forbidden } from '../utils/errors.js';

export async function requireAuth(req, _res, next) {
  try {
    const raw = req.cookies?.[env.sessionCookieName];
    if (!raw) throw unauthorized();
    const session = await Session.findOne({ tokenHash: hashToken(raw), expiresAt: { $gt: new Date() }, revokedAt: null });
    if (!session) throw unauthorized('Your session has expired; please sign in again');
    const user = await User.findById(session.userId);
    if (!user || user.status !== 'ACTIVE') throw unauthorized('This account is unavailable');
    if (['CUSTOMER', 'MERCHANT'].includes(user.role)) {
      const account = await Account.findOne({ userId: user._id, kind: user.role });
      if (!account || account.status !== 'ACTIVE') throw unauthorized('This account is restricted');
      req.account = account;
    }
    session.lastSeenAt = new Date();
    await session.save();
    req.user = user;
    req.session = session;
    next();
  } catch (error) { next(error); }
}

export function requireRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}

export function requireAdminMfa(req, _res, next) {
  if (!['FOUNDER', 'ADMINISTRATOR'].includes(req.user?.role)) return next(forbidden());
  if (!req.user.mfaEnabled) return next(forbidden('Administrator MFA must be enabled before accessing privileged operations'));
  next();
}