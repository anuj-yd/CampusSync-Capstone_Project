import { createHash } from 'node:crypto';
import { AppError, badRequest } from '../../../common/errors/AppError.js';

const canonical = (record) => Object.keys(record).sort().map((key) => [key, record[key]]);

export function reviewVersion({ application, submissionId, documents }, document) {
  const revision = document
    ? ['document', application.id, submissionId, canonical(application), canonical(document)]
    : ['application', application.id, submissionId, canonical(application),
      [...documents].sort((a, b) => a.id - b.id).map(canonical)];
  return `"rv1-${createHash('sha256').update(JSON.stringify(revision)).digest('base64url')}"`;
}

export function requireReviewVersion(req, _res, next) {
  const version = req.headers['if-match'];
  if (version === undefined) return next(new AppError('If-Match is required', 428, 'PRECONDITION_REQUIRED'));
  if (typeof version !== 'string' || !/^"rv1-[A-Za-z0-9_-]{43}"$/.test(version)) {
    return next(badRequest('Expected one strong review version in If-Match', 'VALIDATION_ERROR'));
  }
  req.reviewVersion = version;
  return next();
}

export function assertReviewVersion(version, state, document) {
  if (version !== reviewVersion(state, document)) {
    throw new AppError('Review version is stale', 412, 'PRECONDITION_FAILED');
  }
}
