import { sendSuccess } from '../../../common/responses/apiResponse.js';
import { applicationDetail } from '../services/admissions.service.js';
import { pipeline } from 'node:stream/promises';
import { ROLES } from '../../../common/constants/roles.js';
import { reviewVersion } from '../utils/reviewVersion.js';
import { documentMetadataResponse } from '../services/admissionDocuments.service.js';

export const admissionsController = {
  health(_req, res) {
    return sendSuccess(res, { module: 'admissions', status: 'skeleton' }, 'Admissions module ready');
  },
};

export function createDocumentController(service, review) {
  return {
    async list(req, res) {
      const state = await review.read(req.params.id);
      return sendSuccess(res, state.documents.map((document) => ({
        ...documentMetadataResponse(document), reviewVersion: reviewVersion(state, document),
      })), 'Documents retrieved');
    },
    async upload(req, res) {
      const result = await service.upload(req.params.id, req.user.id, req.body.docType, req.file);
      return sendSuccess(res, result, result.replaced ? 'Document replaced' : 'Document uploaded',
        result.replaced ? 200 : 201);
    },
    async download(req, res) {
      const state = await review.read(req.params.id);
      let version;
      const document = await service.download(req.params.id, req.params.docId, async (current) => {
        if (req.user.role !== ROLES.STUDENT) await review.assertCleared(current);
        version = reviewVersion(state, current);
      });
      if (res.destroyed) {
        document.stream.destroy();
        return;
      }
      res.set({
        'Content-Type': document.mimeType,
        'Content-Disposition': `attachment; filename="${document.originalName}"`,
        'X-Content-Type-Options': 'nosniff',
        ETag: version,
      });
      try {
        await pipeline(document.stream, res);
      } catch {
        // The connection may already be partially written. Never expose storage errors.
        res.destroy();
      }
    },
    async remove(req, res) {
      return sendSuccess(res, await service.remove(req.params.id, req.params.docId, req.user.id),
        'Document metadata removed');
    },
  };
}

export function createApplicationController(service, review) {
  return {
    async create(req, res) {
      return sendSuccess(res, await service.create(req.user.id, req.body), 'Application created', 201);
    },
    async list(req, res) {
      return sendSuccess(res, await service.list(req.user.id, req.query), 'Applications retrieved');
    },
    async get(req, res) {
      const state = await review.read(req.params.id);
      res.set({ ETag: reviewVersion(state), 'Cache-Control': 'private, no-store' });
      return sendSuccess(res, applicationDetail(state.application), 'Application retrieved');
    },
    async update(req, res) {
      return sendSuccess(res, await service.update(req.params.id, req.user.id, req.body), 'Application updated');
    },
    async submit(req, res) {
      return sendSuccess(res, await service.submit(req.params.id, req.user.id, req.admission), 'Application submitted');
    },
    async withdraw(req, res) {
      return sendSuccess(res, await service.withdraw(req.params.id, req.user.id, req.body.reason), 'Application withdrawn');
    },
    async history(req, res) {
      return sendSuccess(res, await service.history(req.params.id), 'Application history retrieved');
    },
  };
}

export function createReviewController(review) {
  function context(req, res) {
    return {
      id: req.params.id, actor: req.user.id, version: req.reviewVersion,
      requestId: res.get('X-Request-Id'),
    };
  }
  return {
    async queue(req, res) {
      return sendSuccess(res, await review.queue(req.query), 'Review queue retrieved');
    },
    transition: (operation) => async (req, res) =>
      sendSuccess(res, await review.transition({ ...context(req, res), operation, reason: req.body.reason }),
        'Application review updated'),
    async verify(req, res) {
      return sendSuccess(res, await review.verify({
        ...context(req, res), docId: req.params.docId, status: req.body.status, reason: req.body.reason,
      }), 'Document verification updated');
    },
    async enrol(req, res) {
      const result = await review.enrol(context(req, res));
      return sendSuccess(res, result, result.idempotent ? 'Application already enrolled' : 'Student enrolled');
    },
  };
}
