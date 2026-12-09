import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { getRedis } from '../config/redis.js';
import { sendError } from '../utils/response.js';

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 100;
const REDIS_WAIT_MS = 50;

async function isRedisReadyForRateLimit(redis) {
  if (!redis) return false;
  if (typeof redis.call !== 'function') return false;
  if (typeof redis.status !== 'string') return true;
  if (redis.status === 'ready') return true;
  if (redis.status !== 'connecting' && redis.status !== 'wait') return false;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      redis.off?.('ready', onReady);
      redis.off?.('error', onError);
      redis.off?.('close', onError);
      redis.off?.('end', onError);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(redis.status === 'ready'), REDIS_WAIT_MS);
    if (timer.unref) timer.unref();

    redis.once?.('ready', onReady);
    redis.once?.('error', onError);
    redis.once?.('close', onError);
    redis.once?.('end', onError);
  });
}

export function createTenantRateLimiter(options = {}) {
  const windowMs = Number(options.windowMs || process.env.RATE_LIMIT_WINDOW_MS || DEFAULT_WINDOW_MS);
  const max = Number(options.max || process.env.RATE_LIMIT_MAX || DEFAULT_MAX_REQUESTS);
  const redisResolver = options.getRedis || getRedis;

  const store =
    options.store ||
    new RedisStore({
      prefix: options.prefix || 'rl:tenant:',
      sendCommand: async (...args) => {
        const redis = redisResolver();
        if (!(await isRedisReadyForRateLimit(redis))) {
          throw new Error('Redis unavailable for rate limiting');
        }
        return redis.call(...args);
      },
    });

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true,
    store,
    keyGenerator: (req) => req.tenant?.orgId || req.tenantId || ipKeyGenerator(req.ip || '127.0.0.1'),
    handler: (req, res) => {
      req.log?.warn(
        { step: 'gateway.rate_limit', tenantId: req.tenant?.orgId || req.tenantId || null },
        'tenant rate limit exceeded'
      );
      return sendError(
        res,
        'RATE_LIMITED',
        'Too many requests for this tenant; please retry shortly',
        null,
        429
      );
    },
  });
}

export const tenantRateLimiter = createTenantRateLimiter();
