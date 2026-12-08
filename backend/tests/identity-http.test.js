import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createCoreRouter } from '../src/modules/core/index.js';
import { serviceUnavailable } from '../src/common/errors/AppError.js';

test('mock Clerk and identity dependencies exercise the real Core route and safe envelopes', async () => {
  const user = {
    id: 7, name: 'Example', role: 'STUDENT', active: true, clerkUserId: 'user_test',
    email: 'private@example.test', student: { id: 8, studentNo: 'CS-2026-CSE-0001' },
  };
  let reads = 0;
  const identityRouter = createCoreRouter({
    async verify(token) {
      if (token === 'failure') throw new Error('SYNTHETIC_SECRET');
      if (token === 'unavailable') throw serviceUnavailable('Authentication provider is unavailable');
      return ['valid', 'inactive'].includes(token) ? { sub: token } : null;
    },
    async resolveIdentity(subject) {
      reads++;
      return { ...user, active: subject === 'valid' };
    },
  });
  const http = request(createApp({ identityRouter }));
  await http.get('/api/core/me').set('X-User-Id', '7').expect(401);
  await http.get('/api/core/me').set('Authorization', 'Bearer malformed token').expect(401);
  await http.get('/api/core/me').set('Authorization', 'Bearer expired').expect(401);
  assert.equal(reads, 0);
  await http.get('/api/core/me').set('Authorization', 'Bearer inactive').expect(403);
  await http.get('/api/core/me').set('Authorization', 'Bearer failure').expect(500, {
    success: false, data: null, message: 'Internal server error', error: { code: 'INTERNAL_ERROR' },
  });
  await http.get('/api/core/me').set('Authorization', 'Bearer unavailable').expect(503);
  await http.get('/api/core/me').set('Authorization', 'Bearer valid').set('X-Role', 'ADMIN').expect(200, {
    success: true,
    data: { user: { id: 7, name: 'Example', role: 'STUDENT', enrolled: true, studentNo: 'CS-2026-CSE-0001' } },
    message: 'Identity resolved',
  });
  await http.get('/api/health').expect(200);
});
