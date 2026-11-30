import { DocType } from '@prisma/client';
import { badRequest, conflict, notFound, serviceUnavailable } from '../../../common/errors/AppError.js';
import { parsePagination } from '../../../common/utils/pagination.js';
import { env } from '../../../config/env.js';
import { privateStorage } from '../../../infrastructure/storage/privateStorage.js';
import { coreService } from '../../core/index.js';
import { officerTransitions } from '../constants/transitions.js';
import { createAdmissionsEventPublisher } from '../integrations/domainEvents.js';
import { createFeesDemandGenerator } from '../integrations/feesProvider.js';
import { createConfiguredMalwareClearanceProvider } from '../integrations/malwareScanner.js';
import { admissionsRepository } from '../repositories/admissions.repository.js';
import { invalidStateTransition } from '../utils/admissionsErrors.js';
import { assertReviewVersion, reviewVersion } from '../utils/reviewVersion.js';
import { MAX_DOCUMENT_BYTES, isDocumentMimeType } from '../validations/document.validation.js';
import { validateCompleteness } from './admissions.service.js';
import { createConfiguredDocumentPolicy } from './documentPolicy.js';

const validTypes = new Set(Object.values(DocType));
const defaultDocumentPolicy = createConfiguredDocumentPolicy({
  approved: env.admissionsDocumentPolicyApproved,
  categories: env.admissionsApprovedCategories,
});
const defaultMalwareClearance = createConfiguredMalwareClearanceProvider({
  enabled: env.malwareScannerEnabled,
  driver: env.malwareScannerDriver,
  nodeEnv: env.nodeEnv,
  productionApproved: env.malwareScannerProductionApproved,
  defenderOptions: {
    timeoutMs: env.malwareScannerTimeoutMs,
    maxConcurrency: env.malwareScannerMaxConcurrency,
    maxSignatureAgeDays: env.malwareScannerMaxSignatureAgeDays,
  },
});
function requireSubmissionHistory(state) {
  if (!Number.isInteger(state.submissionId) || state.submissionId < 1) {
    throw conflict('Submission history is unavailable for review', 'REVIEW_HISTORY_REQUIRED');
  }
}
const getDocument = (state, id) => {
  const doc = state.documents.find((row) => row.id === id && row.admissionId === state.application.id);
  if (!doc) throw notFound('Document not found');
  return doc;
};

export function createAdmissionReviewService({
  repository = admissionsRepository,
  storage = privateStorage,
  core = coreService,
  generateDemands = createFeesDemandGenerator(),
  publishEvent = createAdmissionsEventPublisher(),
  audit = (tx, entry) => core.writeAuditLog(tx, entry),
  getRequiredDocuments = createConfiguredDocumentPolicy(),
  getMalwareClearance = createConfiguredMalwareClearanceProvider(),
  now = () => new Date(),
} = {}) {
  async function read(id) {
    const state = await repository.readReview(id);
    if (!state) throw notFound('Application not found');
    return state;
  }

  async function assertCleared(document) {
    const outcome = await getMalwareClearance({
      admissionId: document.admissionId,
      documentId: document.id,
      objectKey: document.filePath,
      sizeBytes: document.sizeBytes,
      updatedAt: document.updatedAt?.toISOString?.() ?? null,
    });
    if (outcome === 'CLEARED') return;
    if (outcome === 'PENDING' || outcome === 'INFECTED') {
      throw conflict('Document is quarantined', 'DOCUMENT_QUARANTINED');
    }
    throw serviceUnavailable('Document malware clearance is unavailable');
  }

  async function assertAvailable(document) {
    if (!document.filePath || !Number.isInteger(document.sizeBytes) || document.sizeBytes < 1 ||
        document.sizeBytes > MAX_DOCUMENT_BYTES || !isDocumentMimeType(document.mimeType) ||
        !await storage.hasFile(document.filePath, document.sizeBytes)) {
      throw conflict('Required document file is unavailable', 'DOCUMENT_UNAVAILABLE');
    }
    await assertCleared(document);
  }

  async function locked(id, work) {
    try {
      return await repository.transaction(async (tx) => {
        const application = await repository.lock(id, tx);
        if (!application) throw notFound('Application not found');
        return work(await repository.reviewState(application, tx), tx);
      });
    } catch (error) {
      if (error?.code === 'P2034') throw invalidStateTransition();
      throw error;
    }
  }

  return {
    read,
    assertCleared,
    async queue({ status, courseId, academicYearId, submittedFrom, submittedTo, ...pagination }) {
      const { page, limit, skip } = parsePagination(pagination);
      const submittedAt = submittedFrom || submittedTo ? { gte: submittedFrom, lte: submittedTo } : undefined;
      const { items, total } = await repository.list({ status, courseId, academicYearId, submittedAt }, { skip, limit });
      return { items, page, limit, total };
    },
    async transition({ id, actor, operation, version, reason, requestId }) {
      const [from, to] = officerTransitions[operation];
      if (operation === 'approve') {
        const state = await read(id);
        assertReviewVersion(version, state);
        if (state.application.status !== from) throw invalidStateTransition();
        requireSubmissionHistory(state);
        validateCompleteness(state.application);
        const required = getRequiredDocuments(state.application.courseId, state.application.category);
        if (!Array.isArray(required) || !required.length || required.some((type) => !validTypes.has(type))) {
          throw serviceUnavailable('Required-document policy is unavailable');
        }
        const verified = new Map(state.documents.filter((doc) => doc.admissionId === id &&
          doc.verificationStatus === 'VERIFIED').map((doc) => [doc.docType, doc]));
        const missing = [...new Set(required)].filter((type) => !verified.has(type));
        if (missing.length) {
          throw badRequest(`Missing verified required documents: ${missing.join(', ')}`, 'VALIDATION_ERROR');
        }
        await Promise.all(required.map((type) => assertAvailable(verified.get(type))));
      }
      return locked(id, async (state, tx) => {
        // Approval binds the preflight checks to exactly this version under the lock.
        assertReviewVersion(version, state);
        if (state.application.status !== from) throw invalidStateTransition();
        requireSubmissionHistory(state);
        const changedAt = now();
        const updated = await repository.update(id, {
          status: to, reviewedBy: actor, reviewedAt: changedAt,
          ...(operation !== 'startReview' && { decisionReason: reason ?? null }),
          ...(operation === 'approve' && { approvedAt: changedAt }),
        }, tx);
        await repository.addHistory({ admissionId: id, fromStatus: from, toStatus: to,
          changedBy: actor, changedAt, remark: reason }, tx);
        await audit(tx, {
          userId: actor, entity: 'Admission', entityId: id, action: to,
          before: { status: from },
          after: { status: to, changedAt: changedAt.toISOString(), ...(reason && { reason }),
            ...(requestId && { requestId }) },
        });
        return { id, status: updated.status, approvedAt: updated.approvedAt, decisionReason: updated.decisionReason };
      });
    },
    async verify({ id, docId, actor, version, status, reason, requestId }) {
      const before = await read(id);
      const document = getDocument(before, docId);
      assertReviewVersion(version, before, document);
      if (before.application.status !== 'UNDER_REVIEW' || document.verificationStatus === status) {
        throw invalidStateTransition();
      }
      requireSubmissionHistory(before);
      await assertAvailable(document);
      return locked(id, async (state, tx) => {
        const current = getDocument(state, docId);
        assertReviewVersion(version, state, current);
        if (state.application.status !== 'UNDER_REVIEW' || current.verificationStatus === status) {
          throw invalidStateTransition();
        }
        requireSubmissionHistory(state);
        const verifiedAt = now();
        // Unique advancement even when two successful decisions share a clock tick.
        const updatedAt = new Date(Math.max(verifiedAt.getTime(), current.updatedAt.getTime() + 1));
        const updated = await repository.updateVerification(docId, {
          verificationStatus: status, verifiedBy: actor, verifiedAt, updatedAt, remark: reason ?? null,
        }, tx);
        await audit(tx, {
          userId: actor, entity: 'AdmissionDocument', entityId: docId, action: status,
          before: { verificationStatus: current.verificationStatus },
          after: { admissionId: id, verificationStatus: status, verifiedAt: verifiedAt.toISOString(),
            ...(reason && { reason }), ...(requestId && { requestId }) },
        });
        return { id: docId, verificationStatus: updated.verificationStatus, verifiedAt, remark: updated.remark };
      });
    },
    async enrol({ id, actor, version, requestId }) {
      const before = await read(id);
      assertReviewVersion(version, before);
      if (before.application.status === 'ENROLLED' && before.application.studentId) {
        const existingStudent = await core.getStudent(before.application.studentId);
        if (!existingStudent) {
          throw conflict('Enrolled student record is unavailable', 'ENROLMENT_STATE_INVALID');
        }
        return {
          id,
          status: 'ENROLLED',
          studentNo: existingStudent.studentNo,
          demandIds: [],
          total: null,
          idempotent: true,
        };
      }
      if (before.application.status !== 'APPROVED') {
        throw invalidStateTransition();
      }
      requireSubmissionHistory(before);
      validateCompleteness(before.application);

      const required = getRequiredDocuments(before.application.courseId, before.application.category);
      if (!Array.isArray(required) || !required.length || required.some((type) => !validTypes.has(type))) {
        throw serviceUnavailable('Required-document policy is unavailable');
      }
      const verified = new Map(before.documents
        .filter((doc) => doc.admissionId === id && doc.verificationStatus === 'VERIFIED')
        .map((doc) => [doc.docType, doc]));
      const missing = [...new Set(required)].filter((type) => !verified.has(type));
      if (missing.length) {
        throw badRequest(`Missing verified required documents: ${missing.join(', ')}`, 'VALIDATION_ERROR');
      }
      await Promise.all(required.map((type) => assertAvailable(verified.get(type))));
      const clearedRevisions = new Map(
        required.map((type) => {
          const doc = verified.get(type);
          return [doc.id, doc.updatedAt?.getTime?.() ?? null];
        }),
      );

      const result = await locked(id, async (state, tx) => {
        assertReviewVersion(version, state);
        const app = state.application;
        if (app.status === 'ENROLLED' && app.studentId) {
          const existingStudent = await core.getStudent(app.studentId, tx);
          if (!existingStudent) {
            throw conflict('Enrolled student record is unavailable', 'ENROLMENT_STATE_INVALID');
          }
          return {
            id,
            status: 'ENROLLED',
            studentNo: existingStudent.studentNo,
            demandIds: [],
            total: null,
            idempotent: true,
          };
        }
        if (app.status !== 'APPROVED') {
          throw invalidStateTransition();
        }
        requireSubmissionHistory(state);

        const currentVerified = new Map(state.documents
          .filter((doc) => doc.admissionId === id && doc.verificationStatus === 'VERIFIED')
          .map((doc) => [doc.docType, doc]));
        for (const type of required) {
          const doc = currentVerified.get(type);
          if (!doc || clearedRevisions.get(doc.id) !== (doc.updatedAt?.getTime?.() ?? null)) {
            throw invalidStateTransition();
          }
        }

        const photoDoc = currentVerified.get(DocType.PHOTO);
        const { student, termId } = await core.createStudentFromAdmission(tx, {
          userId: app.applicantUserId,
          courseId: app.courseId,
          academicYearId: app.academicYearId,
          name: app.fullName,
          email: app.email,
          phone: app.phone,
          dob: app.dob,
          gender: app.gender,
          address: app.address,
          category: app.category,
          guardianName: app.guardianName,
          guardianPhone: app.guardianPhone,
          photoPath: photoDoc?.filePath ?? null,
        });

        const feesResult = await generateDemands(tx, {
          studentId: student.id,
          courseId: app.courseId,
          academicYearId: app.academicYearId,
          termId,
          category: app.category,
        });

        const changedAt = now();
        await repository.update(id, {
          status: 'ENROLLED',
          studentId: student.id,
          reviewedBy: actor,
          reviewedAt: changedAt,
        }, tx);
        await repository.addHistory({
          admissionId: id,
          fromStatus: 'APPROVED',
          toStatus: 'ENROLLED',
          changedBy: actor,
          changedAt,
        }, tx);
        await audit(tx, {
          userId: actor,
          entity: 'Admission',
          entityId: id,
          action: 'ENROLLED',
          before: { status: 'APPROVED' },
          after: {
            status: 'ENROLLED',
            studentId: student.id,
            studentNo: student.studentNo,
            termId,
            changedAt: changedAt.toISOString(),
            ...(requestId && { requestId }),
          },
        });

        return {
          id,
          status: 'ENROLLED',
          studentNo: student.studentNo,
          internalStudentId: student.id,
          courseId: app.courseId,
          academicYearId: app.academicYearId,
          termId,
          enrolledAt: changedAt.toISOString(),
          demandIds: feesResult.demandIds,
          total: feesResult.total ?? null,
          idempotent: false,
        };
      });

      if (!result.idempotent) {
        publishEvent('student.enrolled', {
          admissionId: result.id,
          studentId: result.internalStudentId,
          studentNo: result.studentNo,
          courseId: result.courseId,
          academicYearId: result.academicYearId,
          termId: result.termId,
          enrolledAt: result.enrolledAt,
        });
      }

      return {
        id: result.id,
        status: result.status,
        studentNo: result.studentNo,
        demandIds: result.demandIds,
        total: result.total,
        idempotent: result.idempotent,
      };
    },
  };
}

export const admissionReviewService = createAdmissionReviewService({
  getRequiredDocuments: defaultDocumentPolicy,
  getMalwareClearance: defaultMalwareClearance,
});
