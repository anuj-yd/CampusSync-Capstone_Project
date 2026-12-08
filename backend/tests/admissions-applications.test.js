import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { requireAuth, verifyClerkSession } from '../src/common/auth/clerkAuth.js';
import { createAdmissionsRouter } from '../src/modules/admissions/routes/admissions.routes.js';
import { createAdmissionsService } from '../src/modules/admissions/services/admissions.service.js';
import { createCourseSelectionValidator } from '../src/modules/admissions/integrations/courseSelection.js';
import { createRequiredDocumentPolicy } from '../src/modules/admissions/services/documentPolicy.js';

const selection = { courseId: 3, academicYearId: 4 };
const complete = {
  fullName: 'Example Student', dob: '2005-05-10', gender: 'Example', phone: '+91 1234567890',
  email: 'example@campus.test', address: 'Example address', category: 'GENERAL',
  guardianName: 'Example Guardian', guardianPhone: '1234567890', lastQualification: 'Example',
  lastBoard: 'Example Board', lastYear: 2024, lastPercentage: 85.25,
};
const time = new Date('2026-11-30T09:00:00Z');
const authUsers = {
  owner: { id: 1, role: 'STUDENT' }, other: { id: 2, role: 'STUDENT' },
  officer: { id: 3, role: 'ADMISSION_OFFICER' }, admin: { id: 4, role: 'ADMIN' },
  accountant: { id: 5, role: 'ACCOUNTANT' },
};

const mockRequiredDocuments = createRequiredDocumentPolicy({ approvedCategories: ['GENERAL', 'TEST_NON_GENERAL'] });

function fixture({ policy = mockRequiredDocuments, validateSelection, now = () => time } = {}) {
  let state = { rows: [], history: [], documents: [] };
  let pending = Promise.resolve();
  let failHistory = false;
  const repository = {
    transaction(run) {
      const work = pending.then(async () => {
        const tx = structuredClone(state);
        const result = await run(tx);
        state = tx;
        return result;
      });
      pending = work.catch(() => {});
      return work;
    },
    create(data, tx) {
      if (tx.rows.some((row) => ['applicantUserId', 'courseId', 'academicYearId']
        .every((key) => row[key] === data[key]))) throw Object.assign(new Error(), { code: 'P2002' });
      const record = { id: tx.rows.length + 1, createdAt: time, updatedAt: time, ...data };
      tx.rows.push(record);
      return record;
    },
    find(id) { return state.rows.find((row) => row.id === id); },
    lockOwned(id, owner, tx) { return tx.rows.find((row) => row.id === id && row.applicantUserId === owner); },
    update(id, data, tx) { return Object.assign(tx.rows.find((row) => row.id === id), data); },
    documentMetadata(id, tx) { return tx.documents.filter(({ admissionId }) => admissionId === id); },
    addHistory(data, tx) {
      if (failHistory) throw new Error('synthetic private database error');
      tx.history.push({ changedAt: time, ...data });
    },
    history(id) {
      return state.history.filter(({ admissionId }) => admissionId === id)
        .map(({ fromStatus, toStatus, changedAt, remark }) => ({ fromStatus, toStatus, changedAt, remark }));
    },
    list({ applicantUserId, status, academicYearId }, { skip, limit }) {
      const own = state.rows.filter((row) => row.applicantUserId === applicantUserId &&
        (!status || row.status === status) && (!academicYearId || row.academicYearId === academicYearId));
      return { items: own.slice().reverse().slice(skip, skip + limit), total: own.length };
    },
  };
  const service = createAdmissionsService({
    repository, now, ...(policy && { getRequiredDocuments: policy }),
    validateSelection: validateSelection ?? createCourseSelectionValidator({
      getAdmissionAvailability: async (course, year) => {
        if (course === 5) return 'COURSE_INACTIVE';
        if (course !== 3) return 'COURSE_NOT_FOUND';
        return year === 4 ? 'AVAILABLE' : 'YEAR_UNAVAILABLE';
      },
    }),
  });
  const app = express();
  app.use(express.json());
  app.use('/api/admissions', createAdmissionsRouter({
    service,
    review: { read: async (id) => ({ application: repository.find(id), submissionId: null, documents: [] }) },
    auth: [
      verifyClerkSession(async (token) => authUsers[token] ? { sub: token } : null),
      requireAuth(async (subject) => ({ ...authUsers[subject], active: true })),
    ],
  }));
  app.use(errorHandler);
  const http = request(app);
  const call = (method, path = '', actor = 'owner') =>
    http[method]('/api/admissions' + path).set('Authorization', 'Bearer ' + actor);
  return {
    call, http, service, get state() { return state; },
    failHistory() { failHistory = true; },
    addDocument(docType = 'PHOTO', extra = {}) {
      state.documents.push({
        admissionId: 1, docType, verificationStatus: 'PENDING',
        filePath: 'PRIVATE_KEY', mimeType: 'application/pdf', sizeBytes: 10, ...extra,
      });
    },
  };
}

test('mock HTTP draft creation validates identity, selection, duplicates and protected fields', async () => {
  const { call, http, service } = fixture();
  await http.post('/api/admissions').send(selection).expect(401);
  await call('post', '', 'officer').send(selection).expect(403);
  await call('post').send({ ...selection, applicantUserId: 2 }).expect(400);
  await call('post').send({ ...selection, status: 'APPROVED' }).expect(400);
  await call('post').send({ ...selection, courseId: 99 }).expect(400);
  const inactive = await call('post').send({ ...selection, courseId: 5 }).expect(400);
  assert.match(inactive.body.message, /inactive/);
  await call('post').send({ ...selection, academicYearId: 99 }).expect(400);
  const created = await call('post').send(selection).expect(201);
  assert.equal(created.body.data.status, 'DRAFT');
  assert.equal(created.body.data.applicantUserId, undefined);
  assert.equal(created.body.data.dob, null);
  await call('post').send(selection).expect(409);
  assert.equal((await service.history(1))[0].fromStatus, null);
});

test('mock HTTP listing, retrieval and draft updates enforce scope and show safe fields', async () => {
  const f = fixture();
  await f.call('post').send(selection).expect(201);
  await f.call('post', '', 'other').send({ ...selection, ...complete }).expect(201);
  await f.call('get', '/me?limit=101').expect(400);
  await f.call('get', '/me?page=0').expect(400);
  await f.call('get', '/me?applicantUserId=2').expect(400);
  const own = (await f.call('get', '/me?status=DRAFT&academicYearId=4&limit=1').expect(200)).body.data;
  assert.equal(own.total, 1);
  assert.equal(own.limit, 1);
  assert.equal(own.items[0].id, 1);
  assert.equal(own.items[0].email, undefined);
  const filtered = (await f.call('get', '/me?status=SUBMITTED').expect(200)).body.data;
  assert.equal(filtered.total, 0);
  await f.call('get', '/1', 'other').expect(403);
  await f.call('get', '/999').expect(404);
  await f.call('get', '/bad').expect(400);
  await f.call('get', '/1', 'officer').expect(200);
  await f.call('get', '/1', 'admin').expect(200);
  await f.call('get', '/1', 'accountant').expect(403);
  await f.call('get', '/1').expect(200);
  for (const body of [{ courseId: 5 }, { status: 'SUBMITTED' }, { dob: '2025-02-31' }, { lastPercentage: 101 }]) {
    await f.call('patch', '/1').send(body).expect(400);
  }
  await f.call('patch', '/1', 'admin').send({ fullName: 'Test' }).expect(403);
  await f.call('patch', '/1', 'other').send({ fullName: 'Test' }).expect(403);
  await f.call('patch', '/1').send({ fullName: 'Test' }).expect(200);
  f.state.rows[0].status = 'CHANGES_REQUESTED';
  await f.call('patch', '/1').send({ address: 'New address' }).expect(200);
  f.state.rows[0].status = 'SUBMITTED';
  await f.call('patch', '/1').send({ address: 'Racing update' }).expect(409);
});

test('mock submission checks completeness, accepts pending document metadata and serializes transitions', async () => {
  let currentTime = time;
  const f = fixture({ now: () => currentTime });
  await f.call('post').send(selection).expect(201);
  await f.call('post', '/1/submit').expect(400);
  await f.call('patch', '/1').send(complete).expect(200);
  const missing = await f.call('post', '/1/submit').expect(400);
  assert.match(missing.body.message, /PHOTO/);
  for (const type of ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']) f.addDocument(type);
  await f.call('post', '/1/submit', 'other').expect(403);
  const concurrent = await Promise.all([f.call('post', '/1/submit'), f.call('post', '/1/submit')]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 200]);
  assert.equal(concurrent[0].body.data.submittedAt, time.toISOString());
  assert.deepEqual(concurrent[0].body.data, concurrent[1].body.data);
  assert.equal(f.state.history.length, 2);
  currentTime = new Date('2026-11-30T09:30:00Z');
  await f.call('post', '/1/submit').expect(200);
  assert.equal(f.state.rows[0].submittedAt.toISOString(), time.toISOString());
  f.state.rows[0].status = 'CHANGES_REQUESTED';
  await f.call('post', '/1/submit').expect(200);
  assert.equal(f.state.history[2].fromStatus, 'CHANGES_REQUESTED');
  assert.equal(f.state.history[1].changedAt.toISOString(), time.toISOString());
  assert.equal(f.state.rows[0].submittedAt.toISOString(), currentTime.toISOString());
  await f.call('patch', '/1').send({ fullName: 'Late change' }).expect(409);

  f.state.rows[0].status = 'CHANGES_REQUESTED';
  const resubmit = f.service.submit(1, 1);
  const simultaneousPatch = f.service.update(1, 1, { fullName: 'Late change' });
  await Promise.all([
    assert.doesNotReject(resubmit),
    assert.rejects(simultaneousPatch, { statusCode: 409 }),
  ]);
});

test('mock withdrawal preserves documents, is terminal and returns safe ordered history', async () => {
  for (const initial of ['DRAFT', 'CHANGES_REQUESTED']) {
    const f = fixture();
    await f.call('post').send(selection).expect(201);
    f.state.rows[0].status = initial;
    f.addDocument();
    await f.call('post', '/1/withdraw', 'other').expect(403);
    await f.call('post', '/1/withdraw').send({ reason: 'Changed plans' }).expect(200);
    await f.call('post', '/1/withdraw').expect(409);
    await f.call('post', '/1/submit').expect(409);
    await f.call('get', '/1/history', 'other').expect(403);
    const response = await f.call('get', '/1/history', 'officer').expect(200);
    assert.deepEqual(response.body.data.map((event) => event.toStatus), ['DRAFT', 'WITHDRAWN']);
    assert.equal(response.body.data[1].remark, 'Changed plans');
    assert.doesNotMatch(JSON.stringify(response.body), /changedBy|PRIVATE_KEY|applicantUserId/);
    assert.equal(f.state.documents.length, 1);
  }
});

test('mock transaction failure rolls back status and absent submission policy fails closed', async () => {
  const f = fixture({ policy: null });
  await f.call('post').send({ ...selection, ...complete }).expect(201);
  f.addDocument();
  await f.call('post', '/1/submit').expect(503);
  assert.equal(f.state.rows[0].status, 'DRAFT');
  f.failHistory();
  const failure = await f.call('post', '/1/withdraw').expect(500);
  assert.doesNotMatch(failure.body.message, /private/);
  assert.equal(f.state.rows[0].status, 'DRAFT');
  assert.equal(f.state.history.length, 1);
  f.state.rows[0].status = 'SUBMITTED';
  await f.call('post', '/1/withdraw').expect(409);
  await assert.rejects(createCourseSelectionValidator()(selection), { statusCode: 503 });

  const submission = fixture();
  await submission.call('post').send({ ...selection, ...complete }).expect(201);
  for (const type of ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']) submission.addDocument(type);
  submission.failHistory();
  await submission.call('post', '/1/submit').expect(500);
  assert.equal(submission.state.rows[0].status, 'DRAFT');
  assert.equal(submission.state.rows[0].submittedAt, undefined);
  assert.equal(submission.state.history.length, 1);
});

test('availability dependency returns safe 503 for a reported outage', async () => {
  const f = fixture({ validateSelection: createCourseSelectionValidator({
    getAdmissionAvailability: async () => 'UNAVAILABLE',
  }) });
  await f.call('post').send(selection).expect(503);
  assert.equal(f.state.rows.length, 0);
});

test('document policy requires category certificates only for approved non-General categories', async () => {
  assert.deepEqual(mockRequiredDocuments(3, 'GENERAL'), ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']);
  assert.deepEqual(mockRequiredDocuments(3, 'TEST_NON_GENERAL'),
    ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET', 'CATEGORY_CERT']);
  assert.throws(() => mockRequiredDocuments(3, 'UNKNOWN'), { statusCode: 400 });
  const f = fixture();
  await f.call('post').send({ ...selection, ...complete, category: 'TEST_NON_GENERAL' }).expect(201);
  for (const type of ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']) f.addDocument(type);
  const missing = await f.call('post', '/1/submit').expect(400);
  assert.match(missing.body.message, /CATEGORY_CERT/);
  f.addDocument('CATEGORY_CERT', { admissionId: 99 });
  await f.call('post', '/1/submit').expect(400);
  f.addDocument('CATEGORY_CERT', { verificationStatus: 'REJECTED' });
  f.state.rows[0].status = 'CHANGES_REQUESTED';
  await f.call('post', '/1/submit').expect(400);
  assert.equal(f.state.rows[0].submittedAt, undefined);
  f.addDocument('CATEGORY_CERT');
  await f.call('post', '/1/submit').expect(200);
  assert.doesNotMatch(JSON.stringify(f.state.history), /PRIVATE_KEY/);
});

test('terminal states reject submission and the unversioned contract cannot distinguish a stale retry', async () => {
  const f = fixture();
  await f.call('post').send({ ...selection, ...complete }).expect(201);
  for (const status of ['REJECTED', 'ENROLLED', 'WITHDRAWN']) {
    f.state.rows[0].status = status;
    await f.call('post', '/1/submit').expect(409);
  }
  // The current contract has no request ID or expected version. An identical
  // request after a review-cycle change is indistinguishable from a new submit.
  for (const type of ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET']) f.addDocument(type);
  f.state.rows[0].status = 'DRAFT';
  await f.call('post', '/1/submit').expect(200);
  const earlierObservation = structuredClone(f.state.rows[0]);
  f.state.rows[0].status = 'CHANGES_REQUESTED';
  await assert.rejects(f.service.submit(1, 1, earlierObservation), { statusCode: 409 });
  await f.call('post', '/1/submit').expect(200);
  assert.equal(f.state.history.filter(({ toStatus }) => toStatus === 'SUBMITTED').length, 2);
});
