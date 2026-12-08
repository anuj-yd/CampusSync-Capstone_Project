import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { asyncController } from '../src/modules/admissions/utils/asyncController.js';
import { createRateLimiter } from '../src/modules/admissions/middleware/foundation.js';
import { createRequestLogger } from '../src/modules/admissions/integrations/requestLogger.js';
import { duplicateRecord, invalidStateTransition } from '../src/modules/admissions/utils/admissionsErrors.js';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { REQUESTS_PER_IP, REQUEST_WINDOW_MS } from '../src/modules/admissions/constants/foundation.js';

function response() {
  return Object.assign(new EventEmitter(), {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; },
  });
}

test('async controller forwards synchronous throws and async rejection', async () => {
  const failure = new Error('failure');
  for (const handler of [() => { throw failure; }, async () => { throw failure; }]) {
    await asyncController(handler)({}, {}, (error) => assert.equal(error, failure));
  }
});

test('rate limit ignores spoofed forwarded headers and resets on time', () => {
  let time = 10;
  const limit = createRateLimiter({ now: () => time });
  const req = { headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  let allowed = 0;
  for (let i = 0; i < REQUESTS_PER_IP; i++) {
    limit(req, response(), () => allowed++);
  }
  assert.equal(allowed, REQUESTS_PER_IP);
  req.headers['x-forwarded-for'] = '192.0.2.5';
  const res = response();
  limit(req, res, () => assert.fail('expected throttling'));
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['Retry-After'], '60');
  assert.equal(res.body.error.code, 'RATE_LIMITED');
  time += REQUEST_WINDOW_MS;
  limit(req, response(), () => allowed++);
  assert.equal(allowed, REQUESTS_PER_IP + 1);
});

test('structured request logs expose only generated metadata', () => {
  const res = response();
  const logs = [];
  createRequestLogger('portal', (line) => logs.push(JSON.parse(line)))(
    { method: 'GET', url: '/example?secret=hidden', body: 'sensitive' }, res, () => {}
  );
  res.emit('finish');
  assert.equal(logs[0].requestId, res.headers['x-request-id']);
  assert.equal(logs[0].statusCode, 200);
  assert.ok(logs[0].durationMs >= 0);
  assert.doesNotMatch(JSON.stringify(logs), /hidden|sensitive/);
});

test('error contract distinguishes conflicts and hides unexpected error details', () => {
  for (const [error, status, code] of [
    [duplicateRecord(), 409, 'DUPLICATE_RECORD'],
    [invalidStateTransition(), 409, 'INVALID_STATE_TRANSITION'],
    [new Error('private path'), 500, 'INTERNAL_ERROR'],
    [{ type: 'entity.parse.failed', message: 'private data' }, 400, 'BAD_REQUEST'],
    [{ type: 'entity.too.large' }, 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    const res = response();
    errorHandler(error, {}, res, assert.fail);
    assert.equal(res.statusCode, status);
    assert.equal(res.body.error.code, code);
    assert.equal(res.body.data, null);
    assert.doesNotMatch(res.body.message, /private/);
  }
});
