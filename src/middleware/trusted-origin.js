import { env } from '../config/env.js';
import { forbidden } from '../utils/errors.js';

const stateChanging = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function trustedOrigin(req, _res, next) {
  if (!stateChanging.has(req.method)) return next();
  const origin = req.get('origin');
  if (origin && origin !== env.frontendOrigin) return next(forbidden('Request origin is not trusted'));
  next();
}