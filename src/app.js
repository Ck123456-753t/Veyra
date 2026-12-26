import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import pinoHttp from 'pino-http';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, getProductionConfigurationIssues } from './config/env.js';
import routes from './routes/index.js';
import { errorHandler } from './middleware/error-handler.js';
import { trustedOrigin } from './middleware/trusted-origin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '../../frontend');
export const app = express();

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"]
    }
  }
}));
app.use(cors({ origin: env.frontendOrigin, credentials: true }));
app.use(express.json({
  limit: '100kb',
  verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer); }
}));
app.use(cookieParser());
app.use(pinoHttp());
app.use('/api/v1', trustedOrigin);
app.use('/api/v1/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/v1/payments', rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/v1', routes);
app.use('/api/v1', (req, res, next) => {
  if (req.path === '/auth/forgot-password' || req.path === '/auth/reset-password') {
    return res.status(501).json({ error: { code: 'NOT_IMPLEMENTED', message: 'Password recovery requires the configured email/SMS delivery provider' } });
  }
  next();
});
function healthPayload(status, checks = {}) {
  return { status, service: 'veyra-api', time: new Date().toISOString(), checks };
}

app.get('/health/live', (_req, res) => res.json(healthPayload('ok')));
app.get('/health/ready', (_req, res) => {
  const configurationIssues = getProductionConfigurationIssues();
  const databaseReady = mongoose.connection.readyState === 1;
  const ready = databaseReady && configurationIssues.length === 0;
  res.status(ready ? 200 : 503).json(healthPayload(ready ? 'ready' : 'not_ready', {
    configuration: { status: configurationIssues.length ? 'invalid' : 'valid', issues: configurationIssues },
    database: { status: databaseReady ? 'up' : 'down', readyState: mongoose.connection.readyState },
    providers: { mpesa: env.mpesaEnabled ? 'enabled' : 'disabled', payout: env.payoutEnabled ? 'enabled' : 'disabled' }
  }));
});
app.get('/health', (_req, res) => res.json(healthPayload('ok')));
app.use(express.static(frontendRoot));
app.get('/', (_req, res) => res.sendFile(path.join(frontendRoot, 'index.html')));
app.use(errorHandler);

export function frontendPath(area) { return path.join(frontendRoot, area, 'index.html'); }