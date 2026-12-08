import { DocType } from '@prisma/client';
import { badRequest, forbidden, serviceUnavailable } from '../../../common/errors/AppError.js';
import { parsePagination } from '../../../common/utils/pagination.js';
import { editableStatuses, studentTransitions } from '../constants/transitions.js';
import { createCourseSelectionValidator } from '../integrations/courseSelection.js';
import { env } from '../../../config/env.js';
import { coreService } from '../../core/index.js';
import { admissionsRepository } from '../repositories/admissions.repository.js';
import { duplicateRecord, invalidStateTransition } from '../utils/admissionsErrors.js';
import { admissionsValidations, editableFields } from '../validations/admissions.validation.js';
import { createConfiguredDocumentPolicy } from './documentPolicy.js';
import { privateStorage } from '../../../infrastructure/storage/privateStorage.js';
import { MAX_DOCUMENT_BYTES, isDocumentMimeType } from '../validations/document.validation.js';

const defaultSelection = createCourseSelectionValidator({
  getAdmissionAvailability: (courseId, academicYearId) =>
    coreService.getAdmissionAvailability(courseId, academicYearId),
});
const defaultDocumentPolicy = createConfiguredDocumentPolicy({
  approved: env.admissionsDocumentPolicyApproved,
  categories: env.admissionsApprovedCategories,
});
const documentTypes = new Set(Object.values(DocType));
const pick = (record, fields) => Object.fromEntries(fields.map((field) => [field, record[field]]));
const summaryFields = ['id', 'courseId', 'academicYearId', 'status', 'createdAt', 'updatedAt', 'submittedAt'];

export function applicationDetail(record) {
  return {
    ...pick(record, [...summaryFields, ...editableFields, 'decisionReason']),
    dob: record.dob ? record.dob.toISOString().slice(0, 10) : null,
    lastPercentage: record.lastPercentage == null ? null : String(record.lastPercentage),
    ...(record.student?.studentNo && { studentNo: record.student.studentNo }),
  };
}

function draftData(input) {
  const data = Object.fromEntries(editableFields.filter((field) => Object.hasOwn(input, field))
    .map((field) => [field, input[field]]));
  if (data.dob) data.dob = new Date(`${data.dob}T00:00:00.000Z`);
  return data;
}

export function validateCompleteness(record) {
  const form = applicationDetail(record);
  const result = admissionsValidations.submission.safeParse({
    ...pick(form, editableFields),
    lastPercentage: record.lastPercentage == null ? null : Number(record.lastPercentage),
  });
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(({ path }) => path[0]))];
    throw badRequest(`Missing or invalid application fields: ${fields.join(', ')}`, 'VALIDATION_ERROR');
  }
}

export function createAdmissionsService({
  repository = admissionsRepository,
  validateSelection = createCourseSelectionValidator(),
  getRequiredDocuments = createConfiguredDocumentPolicy(),
  loadDocumentMetadata = (id, tx) => repository.documentMetadata(id, tx),
  now = () => new Date(),
} = {}) {
  async function mutateOwned(id, applicantUserId, write) {
    try {
      return await repository.transaction(async (tx) => {
        const record = await repository.lockOwned(id, applicantUserId, tx);
        if (!record) throw forbidden('You do not have access to this resource');
        return write(record, tx);
      });
    } catch (error) {
      if (error?.code === 'P2034') throw invalidStateTransition();
      throw error;
    }
  }

  async function transition(id, applicantUserId, action, { reason, observed } = {}) {
    return mutateOwned(id, applicantUserId, async (record, tx) => {
      const status = studentTransitions[action];
      const fromStatus = record.status;
      if (action === 'submit' && fromStatus === status &&
          (!observed || observed.status === status || editableStatuses.includes(observed.status))) {
        return pick(record, summaryFields);
      }
      if (!editableStatuses.includes(fromStatus)) {
        throw invalidStateTransition();
      }
      if (observed && (observed.status !== fromStatus ||
          observed.updatedAt?.getTime() !== record.updatedAt?.getTime())) {
        throw invalidStateTransition();
      }
      const data = { status };
      if (action === 'submit') {
        validateCompleteness(record);
        const required = getRequiredDocuments(record.courseId, record.category);
        if (!Array.isArray(required) || !required.length || required.some((type) => !documentTypes.has(type))) {
          throw serviceUnavailable('Required-document policy is unavailable');
        }
        const metadata = await loadDocumentMetadata(id, tx, required);
        if (!Array.isArray(metadata)) throw serviceUnavailable('Document metadata is unavailable');
        const available = new Set(metadata.filter((document) =>
          document.admissionId === id && ['PENDING', 'VERIFIED'].includes(document.verificationStatus) &&
          typeof document.filePath === 'string' && document.filePath.trim() &&
          isDocumentMimeType(document.mimeType) && Number.isInteger(document.sizeBytes) &&
          document.sizeBytes > 0 && document.sizeBytes <= MAX_DOCUMENT_BYTES)
          .map(({ docType }) => docType));
        const missing = [...new Set(required)].filter((type) => !available.has(type));
        if (missing.length) {
          throw badRequest(`Missing or invalid required documents: ${missing.join(', ')}`, 'VALIDATION_ERROR');
        }
        data.submittedAt = now();
      }
      const updated = await repository.update(id, data, tx);
      await repository.addHistory({
        admissionId: id, changedBy: applicantUserId, fromStatus, toStatus: status,
        ...(data.submittedAt && { changedAt: data.submittedAt }),
        ...(reason && { remark: reason }),
      }, tx);
      return pick(updated, summaryFields);
    });
  }

  return {
    async create(applicantUserId, input) {
      const { courseId, academicYearId } = input;
      await validateSelection({ courseId, academicYearId });
      try {
        return await repository.transaction(async (tx) => {
          const record = await repository.create({
            ...draftData(input), courseId, academicYearId, applicantUserId, status: 'DRAFT',
          }, tx);
          await repository.addHistory({
            admissionId: record.id, fromStatus: null, toStatus: 'DRAFT', changedBy: applicantUserId,
          }, tx);
          return applicationDetail(record);
        });
      } catch (error) {
        if (error?.code === 'P2002') throw duplicateRecord();
        if (error?.code === 'P2003') throw badRequest('The selected course or academic year is unavailable', 'VALIDATION_ERROR');
        throw error;
      }
    },
    async list(applicantUserId, filters) {
      const { page, limit, skip } = parsePagination(filters);
      const { status, academicYearId } = filters;
      const { items, total } = await repository.list({ applicantUserId, status, academicYearId }, { skip, limit });
      return {
        items: items.map((record) => ({
          ...pick(record, summaryFields),
          ...(record.student?.studentNo && { studentNo: record.student.studentNo }),
        })),
        page, limit, total,
      };
    },
    find(id) { return repository.find(id); },
    async history(id) {
      const rows = await repository.history(id);
      return rows.map((event) => pick(event, ['fromStatus', 'toStatus', 'changedAt', 'remark']));
    },
    update(id, applicantUserId, input) {
      return mutateOwned(id, applicantUserId, async (record, tx) => {
        if (!editableStatuses.includes(record.status)) throw invalidStateTransition();
        return applicationDetail(await repository.update(id, draftData(input), tx));
      });
    },
    submit(id, applicantUserId, observed) { return transition(id, applicantUserId, 'submit', { observed }); },
    withdraw(id, applicantUserId, reason) { return transition(id, applicantUserId, 'withdraw', { reason }); },
  };
}

export const admissionsService = createAdmissionsService({
  validateSelection: defaultSelection,
  getRequiredDocuments: defaultDocumentPolicy,
  async loadDocumentMetadata(id, tx, required) {
    const documents = await admissionsRepository.documentMetadata(id, tx);
    const available = await Promise.all(documents.filter(({ docType }) => required.includes(docType)).map(async (document) =>
      await privateStorage.hasFile(document.filePath, document.sizeBytes) ? document : null));
    return available.filter(Boolean);
  },
});
