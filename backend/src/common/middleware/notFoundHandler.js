import { sendError } from '../responses/apiResponse.js';

export function notFoundHandler(_req, res) {
  return sendError(res, 'Route not found', 'NOT_FOUND', 404);
}
