import test from 'node:test';
import assert from 'node:assert/strict';
import { DocType } from '@prisma/client';
import { createAdmissionYearPolicy, createCoreService } from '../src/modules/core/index.js';
import { createCourseSelectionValidator } from '../src/modules/admissions/integrations/courseSelection.js';
import { createMalwareClearanceProvider } from '../src/modules/admissions/integrations/malwareScanner.js';
import {
  MVP_DOCUMENT_CATEGORIES,
  createConfiguredDocumentPolicy,
} from '../src/modules/admissions/services/documentPolicy.js';
import { createAdmissionsService } from '../src/modules/admissions/services/admissions.service.js';
import { createAdmissionReviewService } from '../src/modules/admissions/services/admissionReview.service.js';
import { reviewVersion } from '../src/modules/admissions/utils/reviewVersion.js';

test('admission year policy configuration fails closed when unset or malformed and gates active years explicitly', async () => {
  assert.equal(createAdmissionYearPolicy(''), null);
  assert.equal(createAdmissionYearPolicy('   '), null);
  assert.equal(createAdmissionYearPolicy('2026-27, bad value!'), null);

  const policy = createAdmissionYearPolicy('2026-27, 2027-28');
  assert.equal(typeof policy, 'function');

  const repository = {
    findCourseStatus: async (id) => (id === 1 ? { id: 1, code: 'BTECH', active: true } : { id: 2, code: 'OLD', active: false }),
    findAcademicYearStatus: async (id) => ({
      10: { id: 10, label: '2026-27', active: true },
      11: { id: 11, label: '2025-26', active: true }, // active in DB, NOT enabled for admissions
      12: { id: 12, label: '2026-27', active: false }, // listed, but inactive in DB
    })[id] ?? null,
  };

  const core = createCoreService({ repository, isYearOpenForAdmission: policy });
  const validate = createCourseSelectionValidator({ getAdmissionAvailability: core.getAdmissionAvailability });

  await validate({ courseId: 1, academicYearId: 10 });
  await assert.rejects(validate({ courseId: 1, academicYearId: 11 }), { statusCode: 400 });
  await assert.rejects(validate({ courseId: 1, academicYearId: 12 }), { statusCode: 400 });
  await assert.rejects(validate({ courseId: 2, academicYearId: 10 }), { statusCode: 400 });
});

test('configured document policy stays gated until approved and enforces MVP category matrix', () => {
  const gated = createConfiguredDocumentPolicy({ approved: false });
  assert.throws(() => gated(1, 'GENERAL'), { statusCode: 503 });

  const invalidConfig = createConfiguredDocumentPolicy({ approved: true, categories: 'GENERAL,UNKNOWN' });
  assert.throws(() => invalidConfig(1, 'GENERAL'), { statusCode: 503 });

  const policy = createConfiguredDocumentPolicy({ approved: true });
  assert.deepEqual(policy(1, 'GENERAL'), [DocType.PHOTO, DocType.ID_PROOF, DocType.LAST_MARKSHEET]);
  for (const category of MVP_DOCUMENT_CATEGORIES.filter((c) => c !== 'GENERAL')) {
    assert.deepEqual(policy(1, category), [
      DocType.PHOTO, DocType.ID_PROOF, DocType.LAST_MARKSHEET, DocType.CATEGORY_CERT,
    ]);
  }
  assert.throws(() => policy(1, 'UNSUPPORTED'), { statusCode: 400 });
});

test('submission rejects missing or rejected required documents under MVP document policy', async () => {
  const updatedAt = new Date('2026-11-01T00:00:00.000Z');
  const baseApp = {
    id: 1, courseId: 1, academicYearId: 10, applicantUserId: 7, status: 'CHANGES_REQUESTED',
    createdAt: updatedAt, updatedAt, submittedAt: null, decisionReason: null,
    fullName: 'Student Name', dob: new Date('2005-01-01T00:00:00.000Z'), gender: 'Female',
    phone: '+919999999999', email: 'student@example.test', address: 'Campus Road',
    category: 'OBC', guardianName: 'Guardian', guardianPhone: '+918888888888',
    lastQualification: '12th', lastBoard: 'CBSE', lastYear: 2024, lastPercentage: '90.00',
  };

  const makeDocs = (certStatus) => [
    { admissionId: 1, docType: DocType.PHOTO, verificationStatus: 'VERIFIED', filePath: 'k1', mimeType: 'image/jpeg', sizeBytes: 100 },
    { admissionId: 1, docType: DocType.ID_PROOF, verificationStatus: 'VERIFIED', filePath: 'k2', mimeType: 'application/pdf', sizeBytes: 100 },
    { admissionId: 1, docType: DocType.LAST_MARKSHEET, verificationStatus: 'VERIFIED', filePath: 'k3', mimeType: 'application/pdf', sizeBytes: 100 },
    ...(certStatus ? [{ admissionId: 1, docType: DocType.CATEGORY_CERT, verificationStatus: certStatus, filePath: 'k4', mimeType: 'application/pdf', sizeBytes: 100 }] : []),
  ];

  const makeService = (docs) => createAdmissionsService({
    getRequiredDocuments: createConfiguredDocumentPolicy({ approved: true }),
    loadDocumentMetadata: async () => docs,
    repository: {
      transaction: (fn) => fn({}),
      lockOwned: async () => baseApp,
      update: async (_id, data) => ({ ...baseApp, ...data }),
      addHistory: async () => ({}),
    },
  });

  await assert.rejects(makeService(makeDocs(null)).submit(1, 7), {
    statusCode: 400,
    message: 'Missing or invalid required documents: CATEGORY_CERT',
  });
  await assert.rejects(makeService(makeDocs('REJECTED')).submit(1, 7), {
    statusCode: 400,
    message: 'Missing or invalid required documents: CATEGORY_CERT',
  });
  const submitted = await makeService(makeDocs('PENDING')).submit(1, 7);
  assert.equal(submitted.status, 'SUBMITTED');
});

test('officer approval requires verified documents and fail-closed malware clearance', async () => {
  const updatedAt = new Date('2026-11-01T00:00:00.000Z');
  const app = {
    id: 5, courseId: 1, academicYearId: 10, applicantUserId: 7, status: 'UNDER_REVIEW',
    createdAt: updatedAt, updatedAt, submittedAt: updatedAt, decisionReason: null,
    fullName: 'Student Name', dob: new Date('2005-01-01T00:00:00.000Z'), gender: 'Female',
    phone: '+919999999999', email: 'student@example.test', address: 'Campus Road',
    category: 'GENERAL', guardianName: 'Guardian', guardianPhone: '+918888888888',
    lastQualification: '12th', lastBoard: 'CBSE', lastYear: 2024, lastPercentage: '90.00',
  };
  const docs = [
    { id: 1, admissionId: 5, docType: DocType.PHOTO, verificationStatus: 'VERIFIED', filePath: 'k1', mimeType: 'image/jpeg', sizeBytes: 100, updatedAt },
    { id: 2, admissionId: 5, docType: DocType.ID_PROOF, verificationStatus: 'VERIFIED', filePath: 'k2', mimeType: 'application/pdf', sizeBytes: 100, updatedAt },
    { id: 3, admissionId: 5, docType: DocType.LAST_MARKSHEET, verificationStatus: 'PENDING', filePath: 'k3', mimeType: 'application/pdf', sizeBytes: 100, updatedAt },
  ];
  const state = { application: app, submissionId: 10, documents: docs };
  const version = reviewVersion(state);

  const makeReview = (scanner) => createAdmissionReviewService({
    repository: {
      readReview: async () => state,
      transaction: (fn) => fn({}),
      lock: async () => app,
      reviewState: async () => state,
      update: async (_id, data) => ({ ...app, ...data }),
      addHistory: async () => ({}),
    },
    storage: { hasFile: async () => true },
    audit: async () => ({}),
    getRequiredDocuments: createConfiguredDocumentPolicy({ approved: true }),
    getMalwareClearance: createMalwareClearanceProvider({ scanner }),
  });

  await assert.rejects(
    makeReview(async () => 'CLEARED').transition({ id: 5, actor: 2, operation: 'approve', version }),
    { statusCode: 400, message: 'Missing verified required documents: LAST_MARKSHEET' },
  );

  docs[2].verificationStatus = 'VERIFIED';
  const verifiedVersion = reviewVersion(state);
  await assert.rejects(
    makeReview().transition({ id: 5, actor: 2, operation: 'approve', version: verifiedVersion }),
    { statusCode: 503, message: 'Document malware clearance is unavailable' },
  );
  await assert.rejects(
    makeReview(async () => 'INFECTED').transition({ id: 5, actor: 2, operation: 'approve', version: verifiedVersion }),
    { statusCode: 409, message: 'Document is quarantined' },
  );
  const approved = await makeReview(async () => 'CLEARED').transition({ id: 5, actor: 2, operation: 'approve', version: verifiedVersion });
  assert.equal(approved.status, 'APPROVED');
});
