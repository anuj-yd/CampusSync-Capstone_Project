import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { feesController } from '../src/modules/fees/index.js';
import { createDatabaseReadiness } from '../src/infrastructure/database/readiness.js';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { forbidden } from '../src/common/errors/AppError.js';

test('existing module mounts remain available and Core identity requires authentication', async () => {
  const rawBody = '{ raw payload';
  const handler = feesController.razorpayWebhook;
  let received;
  let app;
  try {
    feesController.razorpayWebhook = (req, res) => {
      received = req.body;
      return handler(req, res);
    };
    app = createApp();
  } finally {
    feesController.razorpayWebhook = handler;
  }
  for (const moduleName of ['admissions', 'portal', 'fees', 'hostel', 'library', 'exams']) {
    const { body, headers } = await request(app).get(`/api/${moduleName}/health`).expect(200);
    assert.equal(body.success, true);
    assert.equal(body.data.module, moduleName);
    assert.ok(headers['x-correlation-id']);
  }
  await request(app).get('/api/core/me').expect(401, {
    success: false,
    data: null,
    message: 'Missing or malformed Authorization header',
    error: { code: 'UNAUTHENTICATED' },
  });
  await request(app).get('/api/health').expect(200);
  await request(app).post('/api/webhooks/razorpay').type('json').send(rawBody)
    .expect(200, {
      success: true,
      data: { received: true },
      message: 'Razorpay webhook placeholder',
    });
  assert.deepEqual(received, Buffer.from(rawBody));
});

const unavailable = {
  success: false, data: null, message: 'Database connection failed', error: { code: 'DB_UNAVAILABLE' },
};

test('readiness preserves success and failure envelopes with independent liveness', async () => {
  const healthy = request(createApp({ checkReadiness: createDatabaseReadiness(async () => {}) }));
  await healthy.get('/api/health/db').expect(200, {
    success: true, data: { status: 'ok', database: 'connected' }, message: 'Database healthy',
  });
  const failing = request(createApp({ checkReadiness: createDatabaseReadiness(async () => {
    throw new Error('synthetic private connection string');
  }) }));
  await failing.get('/api/health/db').expect(503, unavailable);
  await failing.get('/api/health').expect(200);
});

test('concurrent readiness times out once, handles late rejection and recovers', { timeout: 8000 }, async () => {
  const firstProbe = Promise.withResolvers();
  let calls = 0;
  const checkReadiness = createDatabaseReadiness(() => {
    calls++;
    return calls === 1 ? firstProbe.promise : Promise.resolve();
  });
  const http = request(createApp({ checkReadiness }));
  const start = performance.now();
  await Promise.all([
    http.get('/api/health/db').expect(503, unavailable),
    http.get('/api/health/db').expect(503, unavailable),
    http.get('/api/health').expect(200),
  ]);
  assert.ok(performance.now() - start >= 2900);
  await http.get('/api/health/db').timeout({ deadline: 1000 }).expect(503, unavailable);
  assert.equal(calls, 1);
  firstProbe.reject(new Error('late rejection'));
  await new Promise(setImmediate);
  await http.get('/api/health/db').expect(200);
  assert.equal(calls, 2);
});

test('production logs and 404 omit raw request data', async () => {
  const previous = env.nodeEnv;
  const lines = [];
  let app;
  try {
    env.nodeEnv = 'production';
    app = createApp({ logStream: { write: (line) => lines.push(line) } });
  } finally {
    env.nodeEnv = previous;
  }
  const http = request(app);
  await http.get('/api/health?token=SYNTHETIC_QUERY').expect(200);
  await http.get('/SYNTHETIC_PATH?token=SYNTHETIC_QUERY')
    .set('Authorization', 'Bearer SYNTHETIC_AUTH').set('Cookie', 'token=SYNTHETIC_COOKIE')
    .expect(404, { success: false, data: null, message: 'Route not found', error: { code: 'NOT_FOUND' } });
  assert.match(lines[0], /GET \/api\/health 200/);
  assert.match(lines[1], /\[unmatched\] 404/);
  assert.doesNotMatch(lines.join(''), /SYNTHETIC/);
});

test('shared error handler preserves public AppErrors and sanitizes unknown exceptions', () => {
  for (const [error, status, message, code] of [
    [forbidden('Access denied'), 403, 'Access denied', 'FORBIDDEN'],
    [Object.assign(new Error('SYNTHETIC_PRIVATE'), { statusCode: 403, code: 'SYNTHETIC_CODE' }),
      403, 'Forbidden', 'FORBIDDEN'],
    [new Error('SYNTHETIC_PRIVATE'), 500, 'Internal server error', 'INTERNAL_ERROR'],
  ]) {
    errorHandler(error, {}, {
      status(value) { assert.equal(value, status); return this; },
      json(body) { assert.deepEqual(body, { success: false, data: null, message, error: { code } }); },
    });
  }
});

test('shared HTTP protections and parser errors integrate with the app', async () => {
  const app = createApp();
  const response = await request(app).get('/api/admissions/health').expect(200);
  assert.ok(response.headers['x-request-id']);
  assert.equal(response.headers['access-control-allow-origin'], env.frontendUrl);
  assert.match(response.headers['access-control-expose-headers'], /ETag/i);
  const reviewPreflight = await request(app).options('/api/admissions/1/approve')
    .set('Origin', env.frontendUrl).set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'authorization,if-match').expect(204);
  assert.equal(reviewPreflight.headers['access-control-allow-origin'], env.frontendUrl);
  assert.match(reviewPreflight.headers['access-control-allow-headers'], /if-match/i);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  const foreignOrigin = await request(app).get('/api/admissions/health')
    .set('Origin', 'https://untrusted.example').expect(200);
  assert.notEqual(foreignOrigin.headers['access-control-allow-origin'], 'https://untrusted.example');
  await request(app).post('/api/admissions').type('json').send('{ malformed')
    .expect(400, { success: false, data: null, message: 'Malformed request body', error: { code: 'BAD_REQUEST' } });
  await request(app).post('/api/admissions').send({ value: 'x'.repeat(1_048_576) })
    .expect(413, { success: false, data: null, message: 'Request body too large', error: { code: 'PAYLOAD_TOO_LARGE' } });
  await request(app).get('/api/unknown').expect(404);
});
