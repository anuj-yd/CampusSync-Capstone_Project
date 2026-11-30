import { randomUUID } from 'node:crypto';

export function createRequestLogger(moduleName, write = console.info) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    const requestId = randomUUID();
    res.setHeader('x-request-id', requestId);
    res.once('finish', () => {
      // Only server-generated IDs are trusted for structured logging.
      write(JSON.stringify({
        event: 'http.request.completed',
        module: moduleName,
        requestId,
        method: req.method,
        statusCode: res.statusCode,
        durationMs: Number(process.hrtime.bigint() - start) / 1e6,
      }));
    });
    next();
  };
}
