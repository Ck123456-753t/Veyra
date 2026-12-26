import { app } from './app.js';
import { connectDatabase } from './config/database.js';
import { env, assertProductionEnvironment } from './config/env.js';

assertProductionEnvironment();
try {
  await connectDatabase();
  app.listen(env.port, () => console.log(`Veyra API listening on http://localhost:${env.port}`));
} catch (error) {
  console.error('Unable to start Veyra API', error);
  process.exitCode = 1;
}