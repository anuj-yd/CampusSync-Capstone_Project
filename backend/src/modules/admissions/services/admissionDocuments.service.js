import { forbidden, notFound } from '../../../common/errors/AppError.js';
import { privateStorage } from '../../../infrastructure/storage/privateStorage.js';
import { coreService } from '../../core/index.js';
import { editableStatuses } from '../constants/transitions.js';
import { admissionsRepository } from '../repositories/admissions.repository.js';
import { invalidStateTransition } from '../utils/admissionsErrors.js';
import { safeDocumentName, validateDocumentFile } from '../validations/document.validation.js';

const auditSnapshot = ({ docType, verificationStatus }) => ({ docType, verificationStatus });
const cleanupWarning = (stage) => console.warn(JSON.stringify({ event: 'admissions.document.cleanup_pending', stage }));

export function documentMetadataResponse(document) {
  const { id, docType, originalName, mimeType, sizeBytes, verificationStatus, uploadedAt, updatedAt, remark } = document;
  return { id, docType, originalName: safeDocumentName(originalName, mimeType), mimeType, sizeBytes,
    verificationStatus, uploadedAt, updatedAt, remark };
}

export function createAdmissionDocumentsService({
  repository = admissionsRepository, storage = privateStorage,
  audit = (tx, entry) => coreService.writeAuditLog(tx, entry),
  reportCleanup = cleanupWarning, now = () => new Date(),
} = {}) {
  async function withOwnedDraft(admissionId, userId, mutate) {
    try {
      return await repository.transaction(async (tx) => {
        const application = await repository.lockOwned(admissionId, userId, tx);
        if (!application) throw forbidden('You do not have access to this resource');
        if (!editableStatuses.includes(application.status)) throw invalidStateTransition();
        return mutate(tx);
      });
    } catch (error) {
      if (['P2002', 'P2025', 'P2034'].includes(error?.code)) throw invalidStateTransition();
      throw error;
    }
  }

  async function cleanup(key, stage) {
    if (!key) return false;
    try {
      await storage.deleteFile(key);
      return false;
    } catch {
      reportCleanup(stage);
      return true;
    }
  }

  function logChange(tx, userId, action, before, after) {
    return audit(tx, {
      userId, action, entity: 'AdmissionDocument', entityId: (after ?? before).id,
      before: before && auditSnapshot(before), after: after && auditSnapshot(after),
    });
  }

  return {
    find(admissionId, docId) { return repository.findDocument(admissionId, docId); },
    async list(admissionId) {
      return (await repository.listDocuments(admissionId)).map(documentMetadataResponse);
    },
    async upload(admissionId, userId, docType, file) {
      const { extension, ...details } = validateDocumentFile(file);
      const key = await storage.saveFile(file.buffer, extension);
      let commitAttempted = false;
      let result;
      try {
        result = await withOwnedDraft(admissionId, userId, async (tx) => {
          const previous = await repository.findDocumentSlot(admissionId, docType, tx);
          const document = await repository.saveDocument({
            ...details, admissionId, docType, filePath: key, verificationStatus: 'PENDING',
            verifiedBy: null, verifiedAt: null, remark: null, uploadedAt: now(),
          }, previous, tx);
          await logChange(tx, userId, previous ? 'REPLACE' : 'UPLOAD', previous, document);
          commitAttempted = true;
          return { document, previous };
        });
      } catch (error) {
        // An unknown commit outcome can leave metadata pointing at the new file.
        if (commitAttempted && error?.statusCode !== 409) reportCleanup('upload_commit_unknown');
        else await cleanup(key, 'upload_rollback');
        throw error;
      }
      const cleanupPending = result.previous?.filePath !== key &&
        await cleanup(result.previous?.filePath, 'replacement_cleanup');
      return { document: documentMetadataResponse(result.document), replaced: Boolean(result.previous), cleanupPending };
    },
    async download(admissionId, docId, beforeOpen) {
      const document = await repository.findDocument(admissionId, docId);
      if (!document) throw notFound('Document not found');
      const safe = documentMetadataResponse(document);
      await beforeOpen?.(document);
      const stream = await storage.getFileStream(document.filePath);
      if (!stream) throw notFound('Document file not found');
      return { ...safe, stream };
    },
    async remove(admissionId, docId, userId) {
      let commitAttempted = false;
      let document;
      try {
        document = await withOwnedDraft(admissionId, userId, async (tx) => {
          const current = await repository.findDocument(admissionId, docId, tx);
          if (!current) throw notFound('Document not found');
          await repository.deleteDocument(docId, tx);
          await logChange(tx, userId, 'DELETE', current, null);
          commitAttempted = true;
          return current;
        });
      } catch (error) {
        if (commitAttempted && error?.statusCode !== 409) reportCleanup('delete_commit_unknown');
        throw error;
      }
      return { id: docId, cleanupPending: await cleanup(document.filePath, 'deletion_cleanup') };
    },
  };
}

export const admissionDocumentsService = createAdmissionDocumentsService();
