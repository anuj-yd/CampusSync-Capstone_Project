import { randomUUID } from 'node:crypto';

export function correlationIdMiddleware(req, res, next) {
  const correlationId = req.headers['x-correlation-id'] || randomUUID();
  req.correlationId = String(correlationId);
  res.setHeader('x-correlation-id', req.correlationId);
  next();
}
