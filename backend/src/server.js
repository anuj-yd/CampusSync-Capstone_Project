import { env, validateEnv } from './config/env.js';
import { createApp } from './app.js';
import { disconnectPrismaClient } from './infrastructure/database/prisma.js';
import { registerShutdown } from './infrastructure/lifecycle/shutdown.js';

validateEnv();

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`CampusSync backend listening on port ${env.port} (${env.nodeEnv})`);
});

registerShutdown(server, disconnectPrismaClient);
