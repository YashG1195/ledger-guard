import { createHash } from 'crypto';
import { getRedis } from '../config/redis.js';
import { sendError } from '../utils/response.js';
import { getTenantPublicKey } from './keyRegistry.js';
import { verifyPayload } from './signature.js';

const MAX_TIMESTAMP_AGE_MS = 5 * 60 * 1000; // 5 minutes
const MAX_TIMESTAMP_FUTURE_MS = 30 * 1000; // 30 seconds
const REPLAY_TTL_SECONDS = 300; // 5 minutes
const REDIS_CONNECT_WAIT_MS = 100;

function parseTimestampMs(rawTimestamp) {
  const trimmed = rawTimestamp.trim();
  if (/^\d+$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return NaN;
    // Interpret 10-digit values as Unix seconds and larger values as milliseconds
    return num < 1e12 ? num * 1000 : num;
  }

  // Fallback for ISO-8601 strings
  return Date.parse(trimmed);
}

async function ensureRedisReady(redis) {
  if (!redis) return false;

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

    const timer = setTimeout(() => finish(redis.status === 'ready'), REDIS_CONNECT_WAIT_MS);
    if (timer.unref) timer.unref();

    redis.once?.('ready', onReady);
    redis.once?.('error', onError);
    redis.once?.('close', onError);
    redis.once?.('end', onError);
  });
}

export async function verifySignatureMiddleware(req, res, next) {
  const signatureHeader = req.headers['x-signature'];
  const timestampHeader = req.headers['x-timestamp'];

  if (
    typeof signatureHeader !== 'string' ||
    !signatureHeader.trim() ||
    typeof timestampHeader !== 'string' ||
    !timestampHeader.trim()
  ) {
    return sendError(
      res,
      'MISSING_SIGNATURE_HEADERS',
      'Missing required X-Signature or X-Timestamp header',
      null,
      400
    );
  }

  const cleanSignature = signatureHeader.trim();
  const cleanTimestamp = timestampHeader.trim();

  const tsMs = parseTimestampMs(cleanTimestamp);
  const nowMs = Date.now();
  if (
    !Number.isFinite(tsMs) ||
    tsMs < nowMs - MAX_TIMESTAMP_AGE_MS ||
    tsMs > nowMs + MAX_TIMESTAMP_FUTURE_MS
  ) {
    return sendError(res, 'UNAUTHORIZED', 'Invalid request signature', null, 401);
  }

  // Always derive tenant strictly from verified JWT claims
  const orgId = req.tenant?.orgId;
  if (!orgId) {
    return sendError(res, 'UNAUTHORIZED', 'Invalid request signature', null, 401);
  }

  let publicKeyPem = null;
  try {
    publicKeyPem = await getTenantPublicKey(orgId, req.db || null, req.tenant.userId);
  } catch (err) {
    req.log?.error({ err, orgId }, 'failed to retrieve tenant public key');
    return sendError(
      res,
      'SERVICE_UNAVAILABLE',
      'Signature verification service unavailable',
      null,
      503
    );
  }

  if (!publicKeyPem) {
    return sendError(res, 'UNAUTHORIZED', 'Invalid request signature', null, 401);
  }

  const rawBody = req.rawBody !== undefined ? req.rawBody : Buffer.alloc(0);
  const isValid = verifyPayload({
    publicKeyPem,
    rawBody,
    timestamp: cleanTimestamp,
    signatureB64: cleanSignature,
  });

  if (!isValid) {
    return sendError(res, 'UNAUTHORIZED', 'Invalid request signature', null, 401);
  }

  // Replay protection: fail closed (503) if Redis is unavailable for state-changing requests
  const redis = getRedis();
  if (!(await ensureRedisReady(redis))) {
    req.log?.error({ orgId }, 'redis unavailable during signature replay check');
    return sendError(
      res,
      'SERVICE_UNAVAILABLE',
      'Replay protection unavailable — cannot process request',
      null,
      503
    );
  }

  const sigHash = createHash('sha256').update(cleanSignature).digest('hex');
  const replayKey = `sig:${orgId}:${sigHash}`;

  try {
    const acquired = await redis.set(replayKey, '1', 'EX', REPLAY_TTL_SECONDS, 'NX');
    if (acquired !== 'OK') {
      return sendError(res, 'REPLAY_DETECTED', 'Replayed request rejected', null, 409);
    }
  } catch (err) {
    req.log?.error({ err, orgId }, 'redis error during signature replay check');
    return sendError(
      res,
      'SERVICE_UNAVAILABLE',
      'Replay protection unavailable — cannot process request',
      null,
      503
    );
  }

  return next();
}

export default verifySignatureMiddleware;
