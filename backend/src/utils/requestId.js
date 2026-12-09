import { randomUUID } from 'crypto';
import { childLogger } from './logger.js';
import { runWithTraceContext } from './traceContext.js';

export function requestIdMiddleware(req, res, next) {
  const traceId = req.headers['x-trace-id'] || req.headers['x-request-id'] || randomUUID();
  req.id = traceId;
  req.traceId = traceId;
  res.setHeader('X-Request-Id', traceId);
  res.setHeader('X-Trace-Id', traceId);
  req.log = childLogger(traceId, traceId);

  runWithTraceContext(
    {
      traceId,
      tenantId: null,
      startedAt: performance.now(),
    },
    () => next()
  );
}
