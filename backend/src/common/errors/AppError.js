export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const badRequest = (message = 'Malformed request', code = 'BAD_REQUEST') =>
  new AppError(message, 400, code);

export const unauthorized = (message = 'Unauthenticated', code = 'UNAUTHENTICATED') =>
  new AppError(message, 401, code);

export const forbidden = (message = 'Forbidden', code = 'FORBIDDEN') =>
  new AppError(message, 403, code);

export const notFound = (message = 'Resource not found', code = 'NOT_FOUND') =>
  new AppError(message, 404, code);

export const conflict = (message = 'State conflict', code = 'CONFLICT') =>
  new AppError(message, 409, code);

export const unprocessable = (message = 'Policy validation failed', code = 'VALIDATION_ERROR') =>
  new AppError(message, 422, code);

export const serviceUnavailable = (message = 'Service unavailable', code = 'SERVICE_UNAVAILABLE') =>
  new AppError(message, 503, code);
