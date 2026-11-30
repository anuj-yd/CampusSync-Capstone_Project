import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createAdmissionsRouter } from '../src/modules/admissions/routes/admissions.routes.js';
import { createAdmissionReviewService } from '../src/modules/admissions/services/admissionReview.service.js';
import { createAdmissionDocumentsService } from '../src/modules/admissions/services/admissionDocuments.service.js';
import { createRequiredDocumentPolicy } from '../src/modules/admissions/services/documentPolicy.js';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { Readable } from 'node:stream';

const time = new Date('2026-11-30T10:00:00Z');
const form = {
  fullName: 'Example Student', dob: new Date('2005-05-10'), gender: 'Example', phone: '12345',
  email: 'student@example.test', address: 'Example', category: 'GENERAL', guardianName: 'Example',
  guardianPhone: '12345', lastQualification: 'Example', lastBoard: 'Example', lastYear: 2024,
  lastPercentage: 90, submittedAt: time, updatedAt: time, createdAt: time,
};

function fixture({ policy, clear = 'CLEARED', status = 'SUBMITTED' } = {}) {
  const controls = { clear, missing: false, failAudit: false, beforeLock: null };
  let data = {
    applications: [{ ...form, id: 1, applicantUserId: 10, courseId: 3, academicYearId: 4, status },
      { ...form, id: 2, applicantUserId: 20, courseId: 5, academicYearId: 6, status: 'SUBMITTED' }],
    documents: ['PHOTO', 'ID_PROOF', 'LAST_MARKSHEET'].map((docType, i) => ({
      id: i + 1, admissionId: 1, docType, filePath: 'PRIVATE_KEY_' + i, sizeBytes: 4,
      mimeType: 'image/png', originalName: 'photo.png', verificationStatus: 'PENDING',
      uploadedAt: time, updatedAt: time,
    })),
    history: [{ id: 1, admissionId: 1, toStatus: 'SUBMITTED' }], audit: [],
  };
  let tail = Promise.resolve();
  const repository = {
    transaction(work) {
      const task = tail.then(async () => {
        controls.beforeLock?.(data);
        const snapshot = structuredClone(data);
        const result = await work(snapshot);
        data = snapshot;
        return result;
      });
      tail = task.catch(() => {});
      return task;
    },
    find(id, tx = data) { return tx.applications.find((app) => app.id === id); },
    lock(id, tx) { return this.find(id, tx); },
    reviewState(application, tx) {
      const history = tx.history.filter((h) => h.admissionId === application.id && h.toStatus === 'SUBMITTED');
      return { application, submissionId: history.at(-1)?.id ?? null,
        documents: tx.documents.filter((d) => d.admissionId === application.id) };
    },
    readReview(id) {
      const application = this.find(id);
      return application && structuredClone(this.reviewState(application, data));
    },
    findDocument(id, docId) { return data.documents.find((d) => d.admissionId === id && d.id === docId); },
    update(id, fields, tx) { return Object.assign(this.find(id, tx), fields); },
    updateVerification(id, fields, tx) {
      const index = tx.documents.findIndex((doc) => doc.id === id);
      tx.documents[index] = { ...tx.documents[index], ...fields };
      return tx.documents[index];
    },
    addHistory(event, tx) { tx.history.push({ id: tx.history.length + 1, ...event }); },
    history(id) { return data.history.filter((h) => h.admissionId === id); },
    list(where, { skip, limit }) {
      const filtered = data.applications.filter((record) =>
        ['status', 'courseId', 'academicYearId'].every((key) => !where[key] || where[key] === record[key]) &&
        (!where.submittedAt?.gte || record.submittedAt >= where.submittedAt.gte) &&
        (!where.submittedAt?.lte || record.submittedAt <= where.submittedAt.lte));
      return { items: filtered.slice(skip, skip + limit).map(({ id, status }) => ({ id, status })), total: filtered.length };
    },
  };
  const storage = { hasFile: async () => !controls.missing, getFileStream: async () => Readable.from(['test']) };
  const review = createAdmissionReviewService({
    repository, storage, getMalwareClearance: async () => controls.clear, now: () => time,
    ...(policy && { getRequiredDocuments: policy }),
    audit(tx, entry) {
      if (controls.failAudit) throw new Error('test audit failure');
      tx.audit.push(entry);
    },
  });
  const documents = createAdmissionDocumentsService({ repository, storage });
  const app = express();
  app.use(express.json());
  app.use('/api/admissions', createAdmissionsRouter({
    service: { find: repository.find, history: repository.history }, review, documents,
    auth(req, _res, next) {
      req.user = {
        officer: { id: 30, role: 'ADMISSION_OFFICER' }, admin: { id: 40, role: 'ADMIN' },
        student: { id: 10, role: 'STUDENT' }, other: { id: 20, role: 'STUDENT' },
        fees: { id: 50, role: 'ACCOUNTANT' },
      }[req.headers.authorization];
      next();
    },
  }));
  app.use(errorHandler);
  const http = request(app);
  const get = (url = '/1', user = 'officer') => http.get('/api/admissions' + url).set('Authorization', user);
  const mutation = (method, url, tag, body = {}, user = 'officer') => {
    const req = http[method]('/api/admissions' + url).set('Authorization', user);
    if (tag !== undefined) req.set('If-Match', tag);
    return req.send(body);
  };
  const appTag = async () => (await get().expect(200)).headers.etag;
  const docTag = async (i = 0) => (await get('/1/documents').expect(200)).body.data[i].reviewVersion;
  return { get, mutation, appTag, docTag, controls, get data() { return data; } };
}

test('mock review queue filters without writes and authorized detail has an opaque strong version', async () => {
  const f = fixture();
  await f.get('', 'student').expect(403);
  await f.get('', 'fees').expect(403);
  await f.get('', 'anonymous').expect(401);
  await f.get('?limit=101').expect(400);
  await f.get('?submittedFrom=2026-12-02T00:00:00Z&submittedTo=2026-12-01T00:00:00Z').expect(400);
  const result = await f.get('?status=SUBMITTED&courseId=3&academicYearId=4&limit=1', 'admin').expect(200);
  assert.deepEqual(result.body.data, { items: [{ id: 1, status: 'SUBMITTED' }], page: 1, limit: 1, total: 1 });
  const own = await f.get('/1', 'student').expect(200);
  assert.match(own.headers.etag, /^"rv1-[\w-]{43}"$/);
  assert.match(own.headers['cache-control'], /no-store/);
  const denied = await f.get('/1', 'other').expect(403);
  assert.doesNotMatch(denied.headers.etag ?? '', /rv1-/);
  assert.equal(f.data.applications[0].status, 'SUBMITTED');
  assert.equal(f.data.audit.length, 0);
});

test('start review checks authorization, strong syntax, version and status without duplicate history', async () => {
  const f = fixture();
  const tag = await f.appTag();
  const url = '/1/start-review';
  await f.mutation('post', url, undefined, {}, 'admin').expect(403);
  await f.mutation('post', url).expect(428);
  for (const value of ['*', 'W/' + tag, 'invalid', tag + ', ' + tag]) {
    await f.mutation('post', url, value).expect(400);
  }
  await f.mutation('post', '/2/start-review', tag).expect(412);
  const responses = await Promise.all([f.mutation('post', url, tag), f.mutation('post', url, tag)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 412]);
  await f.mutation('post', url, await f.appTag()).expect(409);
  assert.equal(f.data.applications[0].reviewedBy, 30);
  assert.equal(f.data.history.length, 2);
  assert.equal(f.data.audit.length, 1);
});

test('verification binds the current document and gates officer download on clearance', async () => {
  const f = fixture({ status: 'UNDER_REVIEW', clear: 'UNAVAILABLE' });
  const first = await f.docTag();
  const url = '/1/documents/1/verify';
  const body = { status: 'VERIFIED' };
  await f.get('/1/documents/1/download').expect(503);
  await f.mutation('patch', url, first, body).expect(503);
  for (const result of ['PENDING', 'INFECTED', 'SCAN_FAILED']) {
    f.controls.clear = result;
    await f.mutation('patch', url, first, body).expect(result === 'SCAN_FAILED' ? 503 : 409);
  }
  f.controls.clear = 'CLEARED';
  const download = await f.get('/1/documents/1/download').expect(200);
  assert.equal(download.headers.etag, first);
  await f.mutation('patch', url, first, { status: 'REJECTED' }).expect(400);
  await f.mutation('patch', url, first, body, 'student').expect(403);
  await f.mutation('patch', url, first, body, 'admin').expect(403);
  await f.mutation('patch', '/2/documents/1/verify', first, body).expect(404);
  await f.mutation('patch', '/1/documents/2/verify', first, body).expect(412);
  f.data.documents[0].filePath = 'PRIVATE_NEW_GENERATION';
  await f.mutation('patch', url, first, body).expect(412);
  const next = await f.docTag();
  f.controls.missing = true;
  await f.mutation('patch', url, next, body).expect(409);
  f.controls.missing = false;
  f.controls.failAudit = true;
  await f.mutation('patch', url, next, body).expect(500);
  assert.equal(f.data.documents[0].verificationStatus, 'PENDING');
  f.controls.failAudit = false;
  f.controls.beforeLock = (state) => { state.documents[0].filePath = 'PRIVATE_LOCK_GENERATION'; };
  await f.mutation('patch', url, next, body).expect(412);
  f.controls.beforeLock = null;
  const appVersion = await f.appTag();
  await f.mutation('patch', url, await f.docTag(), body).expect(200);
  await f.mutation('post', '/1/approve', appVersion).expect(412);
  await f.mutation('patch', url, await f.docTag(), { status: 'REJECTED', reason: 'Unreadable' }).expect(200);
  assert.equal(f.data.documents[0].verifiedBy, 30);
  assert.equal(f.data.documents[0].remark, 'Unreadable');
  assert.doesNotMatch(JSON.stringify(f.data.audit), /PRIVATE_/);
});

test('correction is visible and an earlier application version cannot cross a resubmission', async () => {
  const f = fixture({ status: 'UNDER_REVIEW' });
  const old = await f.appTag();
  await f.mutation('post', '/1/request-changes', old).expect(400);
  f.controls.failAudit = true;
  await f.mutation('post', '/1/request-changes', old, { reason: 'Correct the address' }).expect(500);
  assert.equal(f.data.history.length, 1);
  assert.equal(f.data.applications[0].status, 'UNDER_REVIEW');
  f.controls.failAudit = false;
  await f.mutation('post', '/1/request-changes', old, { reason: 'Correct the address' }).expect(200);
  assert.equal((await f.get('/1', 'student').expect(200)).body.data.decisionReason, 'Correct the address');
  assert.equal(f.data.documents.length, 3);
  f.data.applications[0].status = 'UNDER_REVIEW';
  f.data.history.push({ id: 99, admissionId: 1, toStatus: 'SUBMITTED' });
  await f.mutation('post', '/1/reject', old, { reason: 'Earlier decision' }).expect(412);
});

test('approval requires approved matrix, verified and cleared files; concurrent decisions commit once', async () => {
  const absent = fixture({ status: 'UNDER_REVIEW' });
  await absent.mutation('post', '/1/approve', await absent.appTag()).expect(503);
  const f = fixture({ status: 'UNDER_REVIEW', policy: createRequiredDocumentPolicy({ approvedCategories: ['GENERAL'] }) });
  await f.mutation('post', '/1/approve', await f.appTag(), {}, 'admin').expect(403);
  await f.mutation('post', '/1/approve', await f.appTag()).expect(400);
  const removed = f.data.documents.pop();
  await f.mutation('post', '/1/approve', await f.appTag()).expect(400);
  f.data.documents.push(removed);
  f.data.documents.forEach((doc) => { doc.verificationStatus = 'VERIFIED'; });
  f.data.documents[0].verificationStatus = 'REJECTED';
  await f.mutation('post', '/1/approve', await f.appTag()).expect(400);
  f.data.documents[0].verificationStatus = 'VERIFIED';
  f.data.applications[0].category = 'UNSUPPORTED';
  await f.mutation('post', '/1/approve', await f.appTag()).expect(400);
  f.data.applications[0].category = 'GENERAL';
  f.controls.missing = true;
  await f.mutation('post', '/1/approve', await f.appTag()).expect(409);
  f.controls.missing = false;
  f.controls.clear = 'UNAVAILABLE';
  await f.mutation('post', '/1/approve', await f.appTag()).expect(503);
  f.controls.clear = 'CLEARED';
  const tag = await f.appTag();
  const results = await Promise.all([f.mutation('post', '/1/approve', tag),
    f.mutation('post', '/1/reject', tag, { reason: 'Decision' })]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 412]);
  const approvedAt = f.data.applications[0].approvedAt;
  await f.mutation('post', '/1/approve', tag).expect(412);
  assert.equal(f.data.applications[0].approvedAt, approvedAt);
  assert.equal(f.data.audit.length, 1);
  assert.equal(f.data.history.length, 2);
  assert.equal(f.data.applications[0].studentId, undefined);
  const success = fixture({ status: 'UNDER_REVIEW', policy: () => ['PHOTO'] });
  success.data.documents[0].verificationStatus = 'VERIFIED';
  const approved = await success.mutation('post', '/1/approve', await success.appTag()).expect(200);
  assert.equal(approved.body.data.approvedAt, time.toISOString());
  const rejection = fixture({ status: 'UNDER_REVIEW' });
  const rejectionTag = await rejection.appTag();
  await rejection.mutation('post', '/1/reject', rejectionTag).expect(400);
  await rejection.mutation('post', '/1/reject', rejectionTag, { reason: 'Decision' }, 'student').expect(403);
  await rejection.mutation('post', '/1/reject', rejectionTag, { reason: 'Decision' }).expect(200);
  assert.equal(rejection.data.applications[0].status, 'REJECTED');
  assert.equal(rejection.data.documents.length, 3);
  await rejection.mutation('post', '/1/reject', await rejection.appTag(), { reason: 'Repeat' }).expect(409);
});

test('approval rejects a document change between clearance checks and the row lock', async () => {
  const f = fixture({ status: 'UNDER_REVIEW', policy: () => ['PHOTO'] });
  f.data.documents[0].verificationStatus = 'VERIFIED';
  const tag = await f.appTag();
  f.controls.beforeLock = (state) => {
    state.documents[0].verificationStatus = 'REJECTED';
  };
  const response = await f.mutation('post', '/1/approve', tag).expect(412);
  assert.equal(response.body.error.code, 'PRECONDITION_FAILED');
  assert.equal(f.data.applications[0].status, 'UNDER_REVIEW');
  assert.equal(f.data.applications[0].approvedAt, undefined);
  assert.equal(f.data.history.length, 1);
  assert.equal(f.data.audit.length, 0);
});
