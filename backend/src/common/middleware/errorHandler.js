import { AppError } from '../errors/AppError.js';
import { sendError } from '../responses/apiResponse.js';

const publicErrors = new Map([
  [400, ['Malformed request', 'BAD_REQUEST']],
  [401, ['Unauthenticated', 'UNAUTHENTICATED']],
  [403, ['Forbidden', 'FORBIDDEN']],
  [404, ['Resource not found', 'NOT_FOUND']],
  [409, ['State conflict', 'CONFLICT']],
  [412, ['Review version is stale', 'PRECONDITION_FAILED']],
  [413, ['Request body too large', 'PAYLOAD_TOO_LARGE']],
  [415, ['Unsupported document media type', 'UNSUPPORTED_MEDIA_TYPE']],
  [422, ['Invalid request payload', 'VALIDATION_ERROR']],
  [428, ['If-Match is required', 'PRECONDITION_REQUIRED']],
  [429, ['Too many requests', 'RATE_LIMITED']],
  [503, ['Service unavailable', 'SERVICE_UNAVAILABLE']],
]);

export function errorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);

  if (err?.type === 'entity.parse.failed') {
    return sendError(res, 'Malformed request body', 'BAD_REQUEST', 400);
  }
  if (err?.type === 'entity.too.large') {
    return sendError(res, 'Request body too large', 'PAYLOAD_TOO_LARGE', 413);
  }
  if (err instanceof AppError && publicErrors.has(err.statusCode)) {
    return sendError(res, err.message, err.code, err.statusCode);
  }
  const statusCode = err?.statusCode ?? err?.status;
  const publicError = publicErrors.get(statusCode);
  if (publicError) {
    const [message, code] = publicError;
    return sendError(res, message, code, statusCode);
  }
  if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 500) {
    return sendError(res, 'Request rejected', 'REQUEST_ERROR', statusCode);
  }
  return sendError(res, 'Internal server error', 'INTERNAL_ERROR', 500);
}
