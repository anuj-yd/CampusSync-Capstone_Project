import { AppError } from '../errors/AppError.js';
import { sendError } from '../responses/apiResponse.js';

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.message, err.code, err.statusCode);
  }

  const statusCode = err?.statusCode || 500;
  const code = err?.code || 'INTERNAL_ERROR';
  const message =
    process.env.NODE_ENV === 'production' && statusCode === 500
      ? 'Internal server error'
      : err?.message || 'Internal server error';

  return sendError(res, message, code, statusCode);
}
