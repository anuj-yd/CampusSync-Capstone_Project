import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionApi, readApplicationProfile } from '../src/services/sessionApi.js';
import { isClerkPublishableKey, portalAccess, signOutToSignIn } from '../src/features/auth/clerkConfig.js';

test('portal waits for Clerk, redirects a guest and requires a real session ID', () => {
  assert.equal(portalAccess({ isLoaded: false }), 'loading');
  assert.equal(portalAccess({ isLoaded: true, isSignedIn: false }), 'sign-in');
  assert.equal(portalAccess({ isLoaded: true, isSignedIn: true }), 'sign-in');
  assert.equal(portalAccess({ isLoaded: true, isSignedIn: true, sessionId: 'test-session' }), 'authenticated');
});

test('Clerk configuration refuses empty and placeholder publishable keys', () => {
  assert.equal(isClerkPublishableKey(''), false);
  assert.equal(isClerkPublishableKey('pk_test_replace_me'), false);
  assert.equal(isClerkPublishableKey('pk_test_' + btoa('clerk.example.test$')), true);
});

test('protected requests use the current token and cannot override the API destination', async () => {
  const requests = [];
  let token = 'first-fixture';
  const call = createSessionApi({ request: async (config) => { requests.push(config); } }, async () => token);
  await call('/core/me');
  token = 'second-fixture';
  await call('/admissions/me', { baseURL: 'https://example.test' });
  for (const path of ['https://example.test/core/me', '//example.test/core/me', '/\\evil.test']) {
    await assert.rejects(call(path), TypeError);
  }
  assert.equal(requests.length, 2);
  assert.deepEqual(requests.map(({ url, headers, baseURL }) => [url, headers.Authorization, baseURL]), [
    ['/core/me', 'Bearer first-fixture', undefined],
    ['/admissions/me', 'Bearer second-fixture', undefined],
  ]);
});

test('session expiry, denied access, conflict and outage use sanitized errors', async () => {
  const noSession = createSessionApi({ request: () => assert.fail('must not request') }, async () => null);
  await assert.rejects(noSession('/core/me'), { kind: 'expired' });
  const offline = createSessionApi({ request: () => assert.fail('must not request') }, async () => {
    throw Object.assign(new Error('synthetic Clerk offline details'), { name: 'ClerkOfflineError' });
  });
  await assert.rejects(offline('/core/me'), { kind: 'unavailable' });
  for (const [status, kind] of [[401, 'expired'], [403, 'forbidden'], [409, 'conflict'], [503, 'unavailable']]) {
    const call = createSessionApi({ request: async () => {
      throw Object.assign(new Error('synthetic private details'), { response: { status } });
    } }, async () => 'fixture');
    await assert.rejects(call('/core/me'), (error) => error.kind === kind && !error.message.includes('private'));
  }
  const aborted = new AbortController();
  aborted.abort();
  const call = createSessionApi({ request: () => assert.fail('must not request') }, async () => 'fixture');
  await assert.rejects(call('/core/me', { signal: aborted.signal }), { kind: 'cancelled' });
});

test('profile uses only backend identity and does not presume an enrolled student', () => {
  const profile = readApplicationProfile({ data: { success: true, data: { user: {
    id: 1, name: 'Fixture', role: 'STUDENT', enrolled: false, email: 'private',
  } } } });
  assert.deepEqual(profile, { id: 1, name: 'Fixture', role: 'STUDENT', enrolled: false, studentNo: null });
  assert.throws(() => readApplicationProfile({ data: { success: true, data: { user: null } } }), { kind: 'unavailable' });
});

test('sign-out delegates session termination to Clerk and redirects to sign-in', async () => {
  const calls = [];
  await signOutToSignIn(async (options) => { calls.push(options); });
  assert.deepEqual(calls, [{ redirectUrl: '/sign-in' }]);
});
