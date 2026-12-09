import mongoose from 'mongoose';
import { getRedis } from '../config/redis.js';
import { connectionManager } from '../db/connectionManager.js';
import { env } from '../config/env.js';

const HEALTH_TIMEOUT_MS = 600;

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} health check timed out`)), ms);
    if (timer.unref) timer.unref();

    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function checkRedisHealth(redisOverride = null) {
  const started = performance.now();
  const redis = redisOverride || getRedis();

  try {
    if (!redis) {
      throw new Error('Redis client unavailable');
    }

    if (typeof redis.status === 'string' && redis.status !== 'ready') {
      if (redis.status !== 'connecting' && redis.status !== 'wait') {
        throw new Error(`Redis client status is ${redis.status}`);
      }
    }

    const pong = await withTimeout(redis.ping(), HEALTH_TIMEOUT_MS, 'Redis');
    if (pong !== 'PONG') {
      throw new Error(`Unexpected Redis PING response: ${pong}`);
    }

    return {
      status: 'up',
      latencyMs: Number((performance.now() - started).toFixed(2)),
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Number((performance.now() - started).toFixed(2)),
      error: err.message,
    };
  }
}

export async function checkMongoHealth() {
  const started = performance.now();
  const active = connectionManager.listActive();

  // Reuse an established active tenant connection when present
  for (const entry of active) {
    const record = connectionManager.connections.get(entry.orgId);
    const conn = record?.connection;
    if (conn && conn.readyState === 1 && conn.db) {
      try {
        await withTimeout(conn.db.admin().ping(), HEALTH_TIMEOUT_MS, 'MongoDB');
        return {
          status: 'up',
          latencyMs: Number((performance.now() - started).toFixed(2)),
          activeTenants: active.length,
        };
      } catch (err) {
        return {
          status: 'down',
          latencyMs: Number((performance.now() - started).toFixed(2)),
          activeTenants: active.length,
          error: err.message,
        };
      }
    }
  }

  // Otherwise run a short-lived probe connection against MONGO_BASE_URI
  const uri = process.env.MONGO_BASE_URI || env.MONGO_BASE_URI;
  const probe = mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: HEALTH_TIMEOUT_MS,
    connectTimeoutMS: HEALTH_TIMEOUT_MS,
    maxPoolSize: 1,
  });

  try {
    await withTimeout(probe.asPromise(), HEALTH_TIMEOUT_MS, 'MongoDB');
    await withTimeout(probe.db.admin().ping(), HEALTH_TIMEOUT_MS, 'MongoDB');
    return {
      status: 'up',
      latencyMs: Number((performance.now() - started).toFixed(2)),
      activeTenants: active.length,
    };
  } catch (err) {
    return {
      status: 'down',
      latencyMs: Number((performance.now() - started).toFixed(2)),
      activeTenants: active.length,
      error: err.message,
    };
  } finally {
    await probe.close(false).catch(() => {});
  }
}

export async function getHealthStatus(probes = {}) {
  const [redis, mongo] = await Promise.all([
    probes.checkRedis ? probes.checkRedis() : checkRedisHealth(),
    probes.checkMongo ? probes.checkMongo() : checkMongoHealth(),
  ]);

  const healthy = redis.status === 'up' && mongo.status === 'up';
  return {
    healthy,
    status: healthy ? 'ok' : 'degraded',
    env: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    checks: {
      redis,
      mongo,
    },
  };
}
