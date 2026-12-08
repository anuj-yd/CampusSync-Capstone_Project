import { badRequest } from '../errors/AppError.js';

export function validateRequest(schema, target = 'body') {
  return (req, _res, next) => {
    if (!schema || typeof schema.safeParse !== 'function') {
      return next();
    }
    const result = schema.safeParse(req[target]);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      return next(badRequest(details || 'Invalid request payload', 'VALIDATION_ERROR'));
    }
    if (target === 'query') {
      req.validatedQuery = result.data;
    } else {
      req[target] = result.data;
    }
    return next();
  };
}
