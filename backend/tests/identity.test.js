import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityResolver } from '../src/modules/core/services/identity.service.js';
import { createClerkProvider } from '../src/common/auth/clerkProvider.js';
import { requireAdmissionAccess } from '../src/modules/admissions/middleware/ownership.js';
import { requireOwnStudentProfile } from '../src/modules/portal/middleware/ownership.js';
import { requireEnrolledStudent, requireRole } from '../src/common/auth/clerkAuth.js';

const profile = {
  id: 'user_a', firstName: 'Test', primaryEmailAddressId: 'email_1',
  emailAddresses: [{ id: 'email_1', emailAddress: 'TEST@example.test', verification: { status: 'verified' } }],
  publicMetadata: { role: 'ADMIN' },
};
const conflict = () => Object.assign(new Error(), { code: 'P2002' });

test('mock provisioning is idempotent and resolves concurrent unique-key conflicts safely', async () => {
  let saved;
  let attempts = 0;
  const repository = {
    findIdentity: async () => saved,
    findIdentityByEmail: async () => null,
    async createStudentIdentity(data) {
      attempts++;
      assert.deepEqual(data, { clerkUserId: 'user_a', email: 'test@example.test', name: 'Test' });
      if (saved) throw conflict();
      saved = { ...data, id: 1, role: 'STUDENT', active: true, student: null };
      return saved;
    },
  };
  const resolve = createIdentityResolver({ repository, loadProfile: async () => profile });
  const [a, b] = await Promise.all([resolve('user_a'), resolve('user_a')]);
  assert.equal(a, b);
  assert.equal(attempts, 2);
  assert.equal(a.role, 'STUDENT');
  assert.equal(a.student, null);
  assert.equal(await resolve('user_a'), a);
  assert.equal(attempts, 2);
  saved = { ...saved, role: 'ADMIN' };
  assert.equal((await resolve('user_a')).role, 'ADMIN');
});

test('mock provisioning rejects unverified email and another Clerk identity with the same email', async () => {
  const repository = {
    findIdentity: async () => null,
    findIdentityByEmail: async () => ({ clerkUserId: 'user_other' }),
    createStudentIdentity: () => assert.fail('must not create'),
  };
  await assert.rejects(createIdentityResolver({ repository, loadProfile: async () => profile })('user_a'),
    { statusCode: 409, code: 'IDENTITY_CONFLICT' });
  const unverified = { ...profile, emailAddresses: [{ ...profile.emailAddresses[0], verification: { status: 'unverified' } }] };
  await assert.rejects(createIdentityResolver({ repository, loadProfile: async () => unverified })('user_a'),
    { statusCode: 403 });
});

const frontendUrl = 'https://portal.example.test';
const issuer = 'https://clerk.example.test';
const config = {
  clerkSecretKey: 'test-placeholder',
  clerkPublishableKey: 'pk_test_' + Buffer.from('clerk.example.test$').toString('base64'),
  frontendUrl,
};

test('Clerk adapter checks mocked SDK outcomes, issuer, party and session type', async () => {
  const valid = { iss: issuer, azp: frontendUrl, sid: 'sess_1', sub: 'user_a' };
  for (const [claims, expected] of [
    [valid, { sub: 'user_a' }], [{ ...valid, azp: 'https://other.test' }, null],
    [{ ...valid, iss: 'https://other.test' }, null], [{ ...valid, sid: undefined }, null],
    [{ ...valid, aud: 'unexpected' }, null], [{ ...valid, sts: 'pending' }, null],
  ]) {
    const provider = createClerkProvider({ config, verify: async (_token, options) => {
      assert.deepEqual(options.authorizedParties, [frontendUrl]);
      return claims;
    } });
    assert.deepEqual(await provider.verifySession('aa.bb.cc'), expected);
  }
  for (const reason of ['token-invalid-signature', 'token-expired']) {
    const provider = createClerkProvider({ config, verify: async () => { throw { reason }; } });
    assert.equal(await provider.verifySession('aa.bb.cc'), null);
  }
  const unavailable = createClerkProvider({ config, verify: async () => {
    throw { reason: 'jwk-remote-failed-to-load' };
  } });
  await assert.rejects(unavailable.verifySession('aa.bb.cc'), { statusCode: 503 });
  assert.equal(await unavailable.verifySession('bad-token'), null);
});

async function status(guard, req) {
  let result;
  await guard(req, {}, (error) => { result = error?.statusCode ?? 200; });
  return result;
}

test('role and ownership checks use trusted local identities and reject guessed IDs', async () => {
  const user = { id: 1, role: 'STUDENT' };
  const params = { id: '7', docId: '9' };
  const load = async () => ({ admissionId: 7, documentId: 9, applicantUserId: 1 });
  const application = requireAdmissionAccess({ load, action: 'owner' });
  const document = requireAdmissionAccess({ load, resource: 'document' });
  assert.equal(await status(application, { params }), 401);
  assert.equal(await status(application, { user, params }), 200);
  assert.equal(await status(application, { user: { ...user, id: 2 }, params }), 403);
  assert.equal(await status(document, { user, params }), 200);
  assert.equal(await status(document, { user, params: { ...params, id: '8' } }), 403);
  assert.equal(await status(document, { user, params: { ...params, docId: '10' } }), 403);
  assert.equal(await status(document, { user: { ...user, role: 'ADMIN' }, params }), 200);
  const review = requireAdmissionAccess({ load, action: 'review' });
  assert.equal(await status(review, { user: { ...user, role: 'ADMIN' }, params }), 403);
  assert.equal(await status(review, { user: { ...user, role: 'ADMISSION_OFFICER' }, params }), 200);
  assert.equal(await status(requireRole('ADMIN'), { user, body: { role: 'ADMIN' } }), 403);
  assert.equal(await status(requireRole('UNKNOWN'), { user: { ...user, role: 'UNKNOWN' } }), 403);
  assert.equal(await status(requireEnrolledStudent, { user }), 403);
  const enrolled = { ...user, student: { id: 11, studentNo: 'CS-TEST' } };
  assert.equal(await status(requireEnrolledStudent, { user: enrolled }), 200);
  assert.equal(await status(requireOwnStudentProfile, { user: enrolled, params: { studentId: '11' } }), 200);
  assert.equal(await status(requireOwnStudentProfile, { user: enrolled, params: { studentId: '12' } }), 403);
});
