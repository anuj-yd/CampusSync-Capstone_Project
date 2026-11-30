import { Router } from 'express';
import { admissionsController, createApplicationController, createDocumentController, createReviewController }
  from '../controllers/admissions.controller.js';
import { createRequestLogger } from '../integrations/requestLogger.js';
import { createRateLimiter } from '../middleware/foundation.js';
import { asyncController } from '../utils/asyncController.js';
import { requireRole } from '../../../common/auth/clerkAuth.js';
import { ROLES } from '../../../common/constants/roles.js';
import { notFound } from '../../../common/errors/AppError.js';
import { validateRequest } from '../../../common/middleware/validateRequest.js';
import { authenticateLocalIdentity } from '../../core/index.js';
import { requireAdmissionAccess } from '../middleware/ownership.js';
import { admissionsService } from '../services/admissions.service.js';
import { admissionsValidations as schema } from '../validations/admissions.validation.js';
import { admissionDocumentsService } from '../services/admissionDocuments.service.js';
import { parseDocumentUpload } from '../middleware/documentUpload.js';
import { documentFields } from '../validations/document.validation.js';
import { editableStatuses } from '../constants/transitions.js';
import { invalidStateTransition } from '../utils/admissionsErrors.js';
import { admissionReviewService } from '../services/admissionReview.service.js';
import { requireReviewVersion } from '../utils/reviewVersion.js';

export function createAdmissionsRouter({
  service = admissionsService, documents = admissionDocumentsService, auth = authenticateLocalIdentity,
  review = admissionReviewService,
} = {}) {
  const router = Router();
  const controller = createApplicationController(service, review);
  const documentController = createDocumentController(documents, review);
  const reviewController = createReviewController(review);
  const student = requireRole(ROLES.STUDENT);
  const readers = requireRole(ROLES.STUDENT, ROLES.ADMIN, ROLES.ADMISSION_OFFICER);
  const reviewers = requireRole(ROLES.ADMIN, ROLES.ADMISSION_OFFICER);
  const officer = requireRole(ROLES.ADMISSION_OFFICER);
  const params = validateRequest(schema.params, 'params');
  const documentParams = validateRequest(schema.documentParams, 'params');
  const access = (action, resource = 'application') => (req, res, next) => requireAdmissionAccess({
    action, resource,
    async load({ admissionId, documentId }) {
      const record = await service.find(admissionId);
      if (!record) throw notFound('Application not found');
      if (record.applicantUserId !== req.user.id && req.user.role === ROLES.STUDENT) return null;
      if (resource === 'document' && !await documents.find(admissionId, documentId)) {
        throw notFound('Document not found');
      }
      req.admission = record;
      return { admissionId: record.id, documentId, applicantUserId: record.applicantUserId };
    },
  })(req, res, next);
  const editable = (req, _res, next) => next(editableStatuses.includes(req.admission.status)
    ? undefined : invalidStateTransition());
  const noStore = (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  };

  router.use(createRequestLogger('admissions'));
  router.get('/health', asyncController(admissionsController.health));
  router.use(createRateLimiter());
  router.post('/', auth, student, validateRequest(schema.create), asyncController(controller.create));
  router.get('/', noStore, auth, reviewers, validateRequest(schema.queue, 'query'), asyncController(reviewController.queue));
  router.get('/me', noStore, auth, student, validateRequest(schema.list, 'query'), asyncController(controller.list));
  router.get('/:id', noStore, auth, readers, params, access('read'), asyncController(controller.get));
  router.get('/:id/history', noStore, auth, readers, params, access('read'), asyncController(controller.history));
  router.patch('/:id', auth, student, params, access('owner'), validateRequest(schema.update), asyncController(controller.update));
  router.post('/:id/submit', auth, student, params, access('owner'), validateRequest(schema.actionBody), asyncController(controller.submit));
  router.post('/:id/withdraw', auth, student, params, access('owner'), validateRequest(schema.withdraw), asyncController(controller.withdraw));
  router.get('/:id/documents', noStore, auth, readers, params, access('read'), asyncController(documentController.list));
  router.post('/:id/documents', noStore, auth, student, params, access('owner'), editable,
    parseDocumentUpload, validateRequest(documentFields), asyncController(documentController.upload));
  router.get('/:id/documents/:docId/download', noStore, auth, readers, documentParams, access('read', 'document'),
    asyncController(documentController.download));
  router.delete('/:id/documents/:docId', noStore, auth, student, documentParams, access('owner', 'document'),
    editable, asyncController(documentController.remove));
  const officerActions = [
    ['start-review', 'startReview', schema.actionBody], ['request-changes', 'requestChanges', schema.reviewReason],
    ['approve', 'approve', schema.actionBody], ['reject', 'reject', schema.reviewReason],
  ];
  for (const [path, operation, body] of officerActions) {
    router.post(`/:id/${path}`, noStore, auth, officer, params, requireReviewVersion,
      validateRequest(body), asyncController(reviewController.transition(operation)));
  }
  router.patch('/:id/documents/:docId/verify', noStore, auth, officer, documentParams, requireReviewVersion,
    validateRequest(schema.verification), asyncController(reviewController.verify));
  router.post('/:id/enrol', noStore, auth, officer, params, requireReviewVersion,
    validateRequest(schema.actionBody), asyncController(reviewController.enrol));
  return router;
}

export const admissionsRouter = createAdmissionsRouter();
