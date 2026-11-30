import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { correlationIdMiddleware } from './common/middleware/correlationId.js';
import { notFoundHandler } from './common/middleware/notFoundHandler.js';
import { errorHandler } from './common/middleware/errorHandler.js';
import { sendSuccess, sendError } from './common/responses/apiResponse.js';
import { databaseReady } from './infrastructure/database/readiness.js';
import { coreRouter } from './modules/core/index.js';
import { admissionsRouter } from './modules/admissions/index.js';
import { portalRouter } from './modules/portal/index.js';
import { feesRouter, feesController } from './modules/fees/index.js';
import { hostelRouter } from './modules/hostel/index.js';
import { libraryRouter } from './modules/library/index.js';
import { examsRouter } from './modules/exams/index.js';

export function createApp({ checkReadiness = databaseReady, logStream, identityRouter = coreRouter } = {}) {
  const app = express();

  app.use(helmet());
  app.use(cors({ origin: env.frontendUrl, credentials: true, exposedHeaders: ['ETag'] }));
  app.use(correlationIdMiddleware);
  if (env.nodeEnv !== 'test') {
    app.use(morgan((tokens, req, res) => {
      const route = typeof req.route?.path === 'string' ? req.route.path : '[unmatched]';
      return [
        tokens.method(req, res), route, tokens.status(req, res),
        `${tokens['response-time'](req, res)} ms`,
      ].join(' ');
    }, { stream: logStream }));
  }

  // Raw-body webhook route MUST be registered before express.json()
  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json' }),
    feesController.razorpayWebhook
  );

  app.use(express.json({ limit: '1mb' }));

  // Health endpoints
  app.get('/api/health', (_req, res) => {
    return sendSuccess(
      res,
      { status: 'ok', service: 'campussync-backend', timezone: env.appTimezone },
      'Service healthy'
    );
  });

  app.get('/api/health/db', async (_req, res) => {
    if (await checkReadiness()) {
      return sendSuccess(res, { status: 'ok', database: 'connected' }, 'Database healthy');
    }
    return sendError(res, 'Database connection failed', 'DB_UNAVAILABLE', 503);
  });

  // Approved module routes
  app.use('/api/core', identityRouter);
  app.use('/api/admissions', admissionsRouter);
  app.use('/api/portal', portalRouter);
  app.use('/api/fees', feesRouter);
  app.use('/api/hostel', hostelRouter);
  app.use('/api/library', libraryRouter);
  app.use('/api/exams', examsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
