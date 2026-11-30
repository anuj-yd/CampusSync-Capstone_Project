import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { DocType } from '@prisma/client';
import { errorHandler } from '../src/common/middleware/errorHandler.js';
import { createFeesDemandGenerator } from '../src/modules/admissions/integrations/feesProvider.js';
import { createAdmissionsRouter } from '../src/modules/admissions/routes/admissions.routes.js';
import { createAdmissionReviewService } from '../src/modules/admissions/services/admissionReview.service.js';
import { createConfiguredDocumentPolicy } from '../src/modules/admissions/services/documentPolicy.js';
import { reviewVersion } from '../src/modules/admissions/utils/reviewVersion.js';
import { conflict } from '../src/common/errors/AppError.js';

function makeEnrolmentFixture({
  status = 'APPROVED',
  studentId = null,
  clearance = 'CLEARED',
  generateDemands,
  existingStudentByUser = null,
} = {}) {
  const updatedAt = new Date('2026-11-15T10:00:00.000Z');
  const app = {
    id: 1,
    applicantUserId: 7,
    courseId: 2,
    academicYearId: 3,
    status,
    studentId,
    fullName: 'Asha Rao',
    dob: new Date('2005-05-01T00:00:00.000Z'),
    gender: 'Female',
    phone: '+919999999999',
    email: 'asha@example.test',
    address: 'Campus Road',
    category: 'GENERAL',
    guardianName: 'Rao',
    guardianPhone: '+918888888888',
    lastQualification: '12th',
    lastBoard: 'CBSE',
    lastYear: 2024,
    lastPercentage: '92.50',
    submittedAt: updatedAt,
    approvedAt: updatedAt,
    createdAt: updatedAt,
    updatedAt,
  };
  const docs = [
    { id: 11, admissionId: 1, docType: DocType.PHOTO, verificationStatus: 'VERIFIED', filePath: 'k1', mimeType: 'image/jpeg', sizeBytes: 100, updatedAt },
    { id: 12, admissionId: 1, docType: DocType.ID_PROOF, verificationStatus: 'VERIFIED', filePath: 'k2', mimeType: 'application/pdf', sizeBytes: 100, updatedAt },
    { id: 13, admissionId: 1, docType: DocType.LAST_MARKSHEET, verificationStatus: 'VERIFIED', filePath: 'k3', mimeType: 'application/pdf', sizeBytes: 100, updatedAt },
  ];
  const state = { application: app, submissionId: 5, documents: docs };
  const events = [];
  const history = [];
  const audits = [];
  let seq = 0;
  let createdStudent = existingStudentByUser;

  const repository = {
    readReview: async () => state,
    transaction: async (work) => {
      const snapshot = { ...app, historyLen: history.length, auditLen: audits.length, seq, createdStudent };
      try {
        return await work({ $queryRaw: async () => [] });
      } catch (err) {
        Object.assign(app, { status: snapshot.status, studentId: snapshot.studentId });
        history.length = snapshot.historyLen;
        audits.length = snapshot.auditLen;
        seq = snapshot.seq;
        createdStudent = snapshot.createdStudent;
        throw err;
      }
    },
    lock: async () => app,
    reviewState: async () => state,
    update: async (_id, data) => Object.assign(app, data),
    addHistory: async (entry) => { history.push(entry); return entry; },
  };

  const core = {
    writeAuditLog: async (_tx, entry) => { audits.push(entry); },
    getStudent: async (id) => (createdStudent?.id === id ? createdStudent : null),
    createStudentFromAdmission: async () => {
      if (createdStudent) throw conflict('Applicant already has a master Student record', 'STUDENT_ALREADY_EXISTS');
      seq += 1;
      createdStudent = { id: 500, studentNo: `CS-2026-BTECH-${String(seq).padStart(4, '0')}` };
      return { student: createdStudent, termId: 1 };
    },
  };

  const review = createAdmissionReviewService({
    repository,
    storage: { hasFile: async () => true },
    core,
    generateDemands: generateDemands ?? createFeesDemandGenerator(),
    publishEvent: (name, payload) => events.push({ name, payload }),
    getRequiredDocuments: createConfiguredDocumentPolicy({ approved: true }),
    getMalwareClearance: async () => clearance,
  });

  const http = express();
  http.use(express.json());
  http.use('/api/admissions', createAdmissionsRouter({
    service: { find: async () => app },
    documents: {},
    review,
    auth: (req, _res, next) => {
      req.user = { id: 20, role: req.headers['x-role'] || 'ADMISSION_OFFICER' };
      next();
    },
  }));
  http.use(errorHandler);

  return { http, app, docs, state, events, history, audits, getSeq: () => seq, getStudent: () => createdStudent };
}

test('enrolment succeeds with injected Fees service, writes history/audit, publishes event, and retries idempotently', async () => {
  const f = makeEnrolmentFixture({
    generateDemands: async (_tx, payload) => {
      assert.equal(payload.studentId, 500);
      return { demandIds: [101], total: '50000.00' };
    },
  });

  const version = reviewVersion(f.state);
  const res = await request(f.http)
    .post('/api/admissions/1/enrol')
    .set('If-Match', version)
    .send({})
    .expect(200);

  assert.equal(res.body.data.status, 'ENROLLED');
  assert.equal(res.body.data.studentNo, 'CS-2026-BTECH-0001');
  assert.deepEqual(res.body.data.demandIds, [101]);
  assert.equal(f.history.at(-1).toStatus, 'ENROLLED');
  assert.equal(f.audits.at(-1).action, 'ENROLLED');
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].name, 'student.enrolled');
  assert.equal(f.events[0].payload.studentNo, 'CS-2026-BTECH-0001');

  // Idempotent retry on ENROLLED state
  const retryVersion = reviewVersion(f.state);
  const retry = await request(f.http)
    .post('/api/admissions/1/enrol')
    .set('If-Match', retryVersion)
    .send({})
    .expect(200);
  assert.equal(retry.body.data.idempotent, true);
  assert.equal(retry.body.data.studentNo, 'CS-2026-BTECH-0001');
  assert.equal(f.events.length, 1);
});

test('enrolment enforces ADMISSION_OFFICER role, APPROVED status, If-Match, clearance, and student uniqueness', async () => {
  const f = makeEnrolmentFixture({ generateDemands: async () => ({ demandIds: [1], total: '10.00' }) });
  const version = reviewVersion(f.state);

  await request(f.http).post('/api/admissions/1/enrol').set('x-role', 'STUDENT').set('If-Match', version).send({}).expect(403);
  await request(f.http).post('/api/admissions/1/enrol').set('x-role', 'ADMIN').set('If-Match', version).send({}).expect(403);
  await request(f.http).post('/api/admissions/1/enrol').set('If-Match', reviewVersion({ ...f.state, submissionId: 999 })).send({}).expect(412);

  const nonApproved = makeEnrolmentFixture({ status: 'UNDER_REVIEW', generateDemands: async () => ({ demandIds: [1], total: '10.00' }) });
  await request(nonApproved.http).post('/api/admissions/1/enrol').set('If-Match', reviewVersion(nonApproved.state)).send({}).expect(409);

  const infected = makeEnrolmentFixture({ clearance: 'INFECTED', generateDemands: async () => ({ demandIds: [1], total: '10.00' }) });
  await request(infected.http).post('/api/admissions/1/enrol').set('If-Match', reviewVersion(infected.state)).send({}).expect(409);

  const duplicateStudent = makeEnrolmentFixture({
    existingStudentByUser: { id: 99, studentNo: 'CS-2026-BTECH-0001' },
    generateDemands: async () => ({ demandIds: [1], total: '10.00' }),
  });
  await request(duplicateStudent.http).post('/api/admissions/1/enrol').set('If-Match', reviewVersion(duplicateStudent.state)).send({}).expect(409);
});

test('enrolment fails closed with 503 FEES_SERVICE_UNAVAILABLE and rolls back on Fees stub or error', async () => {
  const stubFees = makeEnrolmentFixture(); // default uses real feesService Phase 1 stub
  const res = await request(stubFees.http)
    .post('/api/admissions/1/enrol')
    .set('If-Match', reviewVersion(stubFees.state))
    .send({})
    .expect(503);
  assert.equal(res.body.error.code, 'FEES_SERVICE_UNAVAILABLE');
  assert.equal(stubFees.app.status, 'APPROVED');
  assert.equal(stubFees.getSeq(), 0);
  assert.equal(stubFees.getStudent(), null);
  assert.equal(stubFees.events.length, 0);

  const failingFees = makeEnrolmentFixture({
    generateDemands: async () => { throw new Error('DB fee write failed'); },
  });
  await request(failingFees.http)
    .post('/api/admissions/1/enrol')
    .set('If-Match', reviewVersion(failingFees.state))
    .send({})
    .expect(500);
  assert.equal(failingFees.app.status, 'APPROVED');
  assert.equal(failingFees.getSeq(), 0);
  assert.equal(failingFees.getStudent(), null);
  assert.equal(failingFees.events.length, 0);
});
