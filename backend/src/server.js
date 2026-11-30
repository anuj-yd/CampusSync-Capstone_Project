import { env, validateEnv } from './config/env.js';
import { createApp } from './app.js';

validateEnv();

const app = createApp();

app.listen(env.port, () => {
  console.log(`CampusSync backend listening on port ${env.port} (${env.nodeEnv})`);
});
