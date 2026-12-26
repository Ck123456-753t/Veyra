import { env, assertProductionEnvironment } from '../config/env.js';

try {
  assertProductionEnvironment();
  console.log(JSON.stringify({
    status: 'valid',
    environment: env.nodeEnv,
    mongoConfigured: true,
    frontendOrigin: env.frontendOrigin,
    mpesa: env.mpesaEnabled ? 'enabled' : 'disabled',
    payout: env.payoutEnabled ? 'enabled' : 'disabled'
  }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: 'invalid', message: error.message }, null, 2));
  process.exitCode = 1;
}