import test from 'node:test';
import assert from 'node:assert/strict';
import { sendSuccess, sendError } from '../src/common/responses/apiResponse.js';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { notFoundHandler } from '../src/common/middleware/notFoundHandler.js';
import { AppError, forbidden } from '../src/common/errors/AppError.js';
import { ROLES } from '../src/common/constants/roles.js';
import {
  verifyClerkSession,
  requireAuth,
  requireRole,
  requireOwnership,
} from '../src/common/auth/clerkAuth.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('sendSuccess formats standard success envelope', () => {
  const res = createMockRes();
  sendSuccess(res, { id: 1 }, 'Created', 201);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, {
    success: true,
    data: { id: 1 },
    message: 'Created',
  });
});

test('sendError formats standard error envelope', () => {
  const res = createMockRes();
  sendError(res, 'Bad input', 'VALIDATION_ERROR', 422);
  assert.equal(res.statusCode, 422);
  assert.deepEqual(res.body, {
    success: false,
    data: null,
    message: 'Bad input',
    error: { code: 'VALIDATION_ERROR' },
  });
});

test('errorHandler maps AppError to status and code', () => {
  const res = createMockRes();
  errorHandler(forbidden('Access denied'), {}, res, () => {});
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error.code, 'FORBIDDEN');
});

test('notFoundHandler returns 404 envelope', () => {
  const res = createMockRes();
  notFoundHandler({ method: 'GET', originalUrl: '/api/unknown' }, res);
  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('verifyClerkSession fails closed when Authorization header is missing', async () => {
  let nextErr = null;
  const middleware = verifyClerkSession(async () => ({ sub: 'user_123' }));
  await middleware({ headers: {} }, {}, (err) => {
    nextErr = err;
  });
  assert.ok(nextErr instanceof AppError);
  assert.equal(nextErr.statusCode, 401);
});

test('verifyClerkSession attaches clerkUserId when token verifies', async () => {
  const req = { headers: { authorization: 'Bearer valid_token' } };
  let nextErr = null;
  const middleware = verifyClerkSession(async (token) =>
    token === 'valid_token' ? { sub: 'clerk_abc' } : null
  );
  await middleware(req, {}, (err) => {
    nextErr = err;
  });
  assert.equal(nextErr, undefined);
  assert.equal(req.auth.clerkUserId, 'clerk_abc');
});

test('requireAuth rejects inactive local user', async () => {
  const req = { auth: { clerkUserId: 'clerk_abc' } };
  let nextErr = null;
  const middleware = requireAuth(async () => ({ id: 1, role: ROLES.STUDENT, active: false }));
  await middleware(req, {}, (err) => {
    nextErr = err;
  });
  assert.ok(nextErr instanceof AppError);
  assert.equal(nextErr.statusCode, 403);
});

test('requireRole enforces allowed roles', () => {
  let nextErr = null;
  const middleware = requireRole(ROLES.ACCOUNTANT);
  middleware({ user: { id: 1, role: ROLES.STUDENT } }, {}, (err) => {
    nextErr = err;
  });
  assert.equal(nextErr.statusCode, 403);
});

test('requireOwnership denies non-owner', async () => {
  let nextErr = null;
  const middleware = requireOwnership(async () => false);
  await middleware({ user: { id: 1, role: ROLES.STUDENT } }, {}, (err) => {
    nextErr = err;
  });
  assert.equal(nextErr.statusCode, 403);
});
