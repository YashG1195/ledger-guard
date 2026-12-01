import { createHash } from 'crypto';
import { getRedis } from '../config/redis.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const ANALYTICS_CACHE_TTL_SECONDS = 30;
const ANALYTICS_CACHE_PREFIX = 'analytics';
const REDIS_CONNECT_WAIT_MS = 50;

export function hashQueryParams(query = {}) {
  const normalized = {};
  const keys = Object.keys(query)
    .filter((key) => key !== 'orgId' && query[key] !== undefined)
    .sort();

  for (const key of keys) {
    normalized[key] = query[key];
  }

  return createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex')
    .slice(0, 16);
}

export function buildAnalyticsCacheKey(orgId, route, query = {}) {
  const cleanRoute = String(route || 'index').replace(/^\/+/, '') || 'index';
  const queryHash = hashQueryParams(query);
  return `${ANALYTICS_CACHE_PREFIX}:${orgId}:${cleanRoute}:${queryHash}`;
}

async function isRedisAvailable(redis) {
  if (!redis) return false;

  // Test mocks typically omit `status`; only inspect status when present on ioredis clients
  if (typeof redis.status !== 'string') {
    return true;
  }

  if (redis.status === 'ready') {
    return true;
  }

  if (redis.status !== 'connecting' && redis.status !== 'wait') {
    return false;
  }

  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      redis.off?.('ready', onReady);
      redis.off?.('error', onError);
      redis.off?.('close', onError);
      redis.off?.('end', onError);
    };

    const finish = (ready) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ready);
    };

    const onReady = () => finish(true);
    const onError = () => finish(false);

    // Fail open quickly so read endpoints never stall if Redis is down
    const timer = setTimeout(() => finish(redis.status === 'ready'), REDIS_CONNECT_WAIT_MS);
    if (timer.unref) timer.unref();

    redis.once?.('ready', onReady);
    redis.once?.('error', onError);
    redis.once?.('close', onError);
    redis.once?.('end', onError);
  });
}

export async function getCachedAnalytics(redis, key, log) {
  if (!(await isRedisAvailable(redis))) {
    return null;
  }

  try {
    const raw = await redis.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    log?.warn({ err, key }, 'analytics cache read failed; failing open');
    return null;
  }
}

export async function setCachedAnalytics(
  redis,
  key,
  payload,
  log,
  ttlSeconds = ANALYTICS_CACHE_TTL_SECONDS
) {
  if (!(await isRedisAvailable(redis))) {
    return false;
  }

  try {
    await redis.setex(key, ttlSeconds, JSON.stringify(payload));
    return true;
  } catch (err) {
    log?.warn({ err, key }, 'analytics cache write failed; continuing without cache');
    return false;
  }
}

export async function invalidateTenantAnalyticsCache(redis, orgId, log) {
  if (!orgId || !(await isRedisAvailable(redis))) {
    return 0;
  }

  const pattern = `${ANALYTICS_CACHE_PREFIX}:${orgId}:*`;

  try {
    let deleted = 0;

    if (typeof redis.scan === 'function') {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
        cursor = String(nextCursor);
        if (Array.isArray(keys) && keys.length > 0) {
          await redis.del(...keys);
          deleted += keys.length;
        }
      } while (cursor !== '0');
    } else if (typeof redis.keys === 'function') {
      const keys = await redis.keys(pattern);
      if (Array.isArray(keys) && keys.length > 0) {
        await redis.del(...keys);
        deleted = keys.length;
      }
    }

    return deleted;
  } catch (err) {
    log?.warn({ err, orgId }, 'analytics cache invalidation failed');
    return 0;
  }
}

export function withAnalyticsCache(routeName, handler) {
  return asyncHandler(async (req, res, next) => {
    const orgId = req.tenant?.orgId || req.tenantId;
    const route = routeName || req.path.replace(/^\/+/, '') || 'index';
    const key = buildAnalyticsCacheKey(orgId, route, req.query);
    const redis = getRedis();

    const cached = await getCachedAnalytics(redis, key, req.log);
    if (cached) {
      res.set('X-Cache', 'HIT');
      return res.status(200).json(cached);
    }

    const data = await handler(req, res, next);
    const envelope = {
      success: true,
      data,
      error: null,
    };

    await setCachedAnalytics(redis, key, envelope, req.log, ANALYTICS_CACHE_TTL_SECONDS);
    res.set('X-Cache', 'MISS');
    return res.status(200).json(envelope);
  });
}
