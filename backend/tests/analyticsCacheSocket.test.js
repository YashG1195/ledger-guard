import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

jest.setTimeout(120_000);

function createControllableRedisMock() {
  const store = new Map();
  let failMode = false;

  const isExpired = (entry) => entry.expiresAt !== null && Date.now() > entry.expiresAt;

  const matchPattern = (key, pattern) => {
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(key);
  };

  return {
    store,
    status: 'ready',
    setFailMode(enabled) {
      failMode = enabled;
    },
    get: jest.fn(async (key) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      const entry = store.get(key);
      if (!entry || isExpired(entry)) {
        store.delete(key);
        return null;
      }
      return entry.value;
    }),
    setex: jest.fn(async (key, seconds, value) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      store.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
      return 'OK';
    }),
    del: jest.fn(async (...keys) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      let count = 0;
      for (const k of keys) {
        if (store.delete(k)) count += 1;
      }
      return count;
    }),
    scan: jest.fn(async (_cursor, _matchKeyword, pattern) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      const matching = [];
      for (const [k, entry] of store.entries()) {
        if (!isExpired(entry) && matchPattern(k, pattern)) {
          matching.push(k);
        }
      }
      return ['0', matching];
    }),
    keys: jest.fn(async (pattern) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      const matching = [];
      for (const [k, entry] of store.entries()) {
        if (!isExpired(entry) && matchPattern(k, pattern)) {
          matching.push(k);
        }
      }
      return matching;
    }),
  };
}

const mockRedis = createControllableRedisMock();

jest.unstable_mockModule('../src/config/redis.js', async () => ({
  getRedis: () => mockRedis,
  disconnectRedis: async () => {},
}));

const { createApp } = await import('../src/app.js');
const { connectionManager } = await import('../src/db/connectionManager.js');

function resolveKey(envVar, filename) {
  const p = process.env[envVar] ?? path.resolve('keys', filename);
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return readFileSync(path.resolve('backend', 'keys', filename), 'utf8');
  }
}

function mintTenantToken(orgId, userId = `usr_${orgId}`, role = 'admin') {
  const privateKey = resolveKey('JWT_PRIVATE_KEY_PATH', 'private.pem');
  return jwt.sign(
    { sub: userId, orgId, role },
    privateKey,
    { algorithm: 'RS256', expiresIn: '15m' }
  );
}

// Lightweight Engine.IO v4 polling client so Socket.IO room isolation runs over a real HTTP port
async function connectSocketPollingClient(baseUrl, token) {
  const handshakeRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  const handshakeBody = await handshakeRes.text();
  const sidMatch = handshakeBody.match(/"sid":"([^"]+)"/);
  if (!sidMatch) {
    throw new Error(`Failed to extract Engine.IO sid from: ${handshakeBody}`);
  }
  const sid = sidMatch[1];

  const authRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
    method: 'POST',
    body: `40${JSON.stringify({ token })}`,
  });
  if (!authRes.ok) {
    throw new Error(`Socket.IO namespace auth failed: ${authRes.status}`);
  }

  // Drain initial namespace connect ack ("40{...}")
  const ackRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`);
  const ackBody = await ackRes.text();
  if (!ackBody.startsWith('40')) {
    throw new Error(`Unexpected Socket.IO connect ack: ${ackBody}`);
  }

  return {
    sid,
    async nextEvent(timeoutMs = 500) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
          signal: controller.signal,
        });
        const text = await res.text();
        // Engine.IO records can be separated by \x1e
        const packets = text.split('\x1e');
        for (const pkt of packets) {
          if (pkt.startsWith('42')) {
            const parsed = JSON.parse(pkt.slice(2));
            return { event: parsed[0], payload: parsed[1] };
          }
        }
        return null;
      } catch (err) {
        if (err.name === 'AbortError') return null;
        throw err;
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
        method: 'POST',
        body: '41',
      }).catch(() => {});
    },
  };
}

describe('Analytics Redis Cache & Socket.IO Room Isolation', () => {
  let replSet;
  let app;
  let httpServer;
  let baseUrl;
  let tokenA;
  let tokenB;
  let connA;
  let connB;

  const TENANT_A = 'org_cache_alpha';
  const TENANT_B = 'org_cache_beta';

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const uri = replSet.getUri();
    process.env.MONGO_BASE_URI = uri;
    connectionManager.setTenantUri(TENANT_A, uri);
    connectionManager.setTenantUri(TENANT_B, uri);

    connA = await connectionManager.getTenantConnection(TENANT_A);
    connB = await connectionManager.getTenantConnection(TENANT_B);

    tokenA = mintTenantToken(TENANT_A);
    tokenB = mintTenantToken(TENANT_B);

    ({ app, httpServer } = createApp());
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise((resolve) => httpServer.close(resolve));
    await connectionManager.disconnectAll();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    mockRedis.setFailMode(false);
    mockRedis.store.clear();
    jest.clearAllMocks();

    await connA.model('UsageEvent').deleteMany({});
    await connB.model('UsageEvent').deleteMany({});
    await connA.model('TenantSettings').deleteMany({});
    await connB.model('TenantSettings').deleteMany({});
  });

  describe('Redis caching (hit/miss, TTL, and fail-open)', () => {
    it('serves MISS then HIT with 30s TTL and avoids duplicate DB aggregation', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');
      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'compute',
        cost: 4200,
        timestamp: now,
      });

      const aggregateSpy = jest.spyOn(UsageEventA, 'aggregate');

      // First call -> cache MISS, writes key with 30s TTL
      const first = await request(app)
        .get(`/analytics/usage?range=7d&granularity=day&toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(first.status).toBe(200);
      expect(first.headers['x-cache']).toBe('MISS');
      expect(aggregateSpy).toHaveBeenCalledTimes(1);
      expect(mockRedis.setex).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`^analytics:${TENANT_A}:usage:[a-f0-9]{16}$`)),
        30,
        expect.any(String)
      );

      // Second call with reordered query params -> cache HIT, DB not queried again
      const second = await request(app)
        .get(`/analytics/usage?toDate=${encodeURIComponent(now.toISOString())}&granularity=day&range=7d`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(second.status).toBe(200);
      expect(second.headers['x-cache']).toBe('HIT');
      expect(second.body).toEqual(first.body);
      expect(aggregateSpy).toHaveBeenCalledTimes(1);

      aggregateSpy.mockRestore();
    });

    it('caches all /analytics routes (/by-resource, /limits, /summary, /trends)', async () => {
      const routes = ['/analytics/by-resource', '/analytics/limits', '/analytics/summary', '/analytics/trends'];

      for (const route of routes) {
        const r1 = await request(app).get(route).set('Authorization', `Bearer ${tokenA}`);
        expect(r1.status).toBe(200);
        expect(r1.headers['x-cache']).toBe('MISS');

        const r2 = await request(app).get(route).set('Authorization', `Bearer ${tokenA}`);
        expect(r2.status).toBe(200);
        expect(r2.headers['x-cache']).toBe('HIT');
      }

      const storedKeys = Array.from(mockRedis.store.keys());
      expect(storedKeys.some((k) => k.startsWith(`analytics:${TENANT_A}:by-resource:`))).toBe(true);
      expect(storedKeys.some((k) => k.startsWith(`analytics:${TENANT_A}:limits:`))).toBe(true);
      expect(storedKeys.some((k) => k.startsWith(`analytics:${TENANT_A}:summary:`))).toBe(true);
      expect(storedKeys.some((k) => k.startsWith(`analytics:${TENANT_A}:trends:`))).toBe(true);
    });

    it('fails open when Redis is down and serves fresh DB data', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');
      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'storage',
        cost: 1500,
        timestamp: now,
      });

      mockRedis.setFailMode(true);

      const res = await request(app)
        .get(`/analytics/by-resource?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.labels).toEqual(['storage']);
      expect(res.body.data.datasets[0].data).toEqual([15]);
    });
  });

  describe('Cross-tenant cache isolation', () => {
    it('isolates cached entries per tenant even with identical query params and spoofed orgId', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const UsageEventB = connB.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');

      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'compute',
        cost: 8000,
        timestamp: now,
      });

      await UsageEventB.create({
        orgId: TENANT_B,
        resource: 'api_calls',
        cost: 1200,
        timestamp: now,
      });

      const query = `range=7d&granularity=day&toDate=${encodeURIComponent(now.toISOString())}`;

      // Warm Tenant A cache
      const resA1 = await request(app)
        .get(`/analytics/by-resource?${query}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(resA1.status).toBe(200);
      expect(resA1.headers['x-cache']).toBe('MISS');
      expect(resA1.body.data.labels).toEqual(['compute']);
      expect(resA1.body.data.datasets[0].data).toEqual([80]);

      // Tenant B with exact same query AND spoofed orgId=TENANT_A must NOT hit Tenant A cache
      const resB1 = await request(app)
        .get(`/analytics/by-resource?${query}&orgId=${TENANT_A}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(resB1.status).toBe(200);
      expect(resB1.headers['x-cache']).toBe('MISS');
      expect(resB1.body.data.labels).toEqual(['api_calls']);
      expect(resB1.body.data.datasets[0].data).toEqual([12]);

      // Subsequent Tenant B request hits Tenant B's own cache
      const resB2 = await request(app)
        .get(`/analytics/by-resource?${query}&orgId=${TENANT_A}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(resB2.status).toBe(200);
      expect(resB2.headers['x-cache']).toBe('HIT');
      expect(resB2.body.data.labels).toEqual(['api_calls']);
    });

    it('invalidates only the recording tenant cache keys when new usage is recorded', async () => {
      // Warm caches for both Tenant A and Tenant B
      await request(app).get('/analytics/limits').set('Authorization', `Bearer ${tokenA}`);
      await request(app).get('/analytics/limits').set('Authorization', `Bearer ${tokenB}`);

      expect(Array.from(mockRedis.store.keys()).some((k) => k.startsWith(`analytics:${TENANT_A}:`))).toBe(true);
      expect(Array.from(mockRedis.store.keys()).some((k) => k.startsWith(`analytics:${TENANT_B}:`))).toBe(true);

      // Tenant A records new usage
      const postRes = await request(app)
        .post('/analytics/usage')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ resource: 'bandwidth', cost: 3500 });

      expect(postRes.status).toBe(201);

      // Tenant A keys must be cleared, Tenant B keys must remain cached
      const remainingKeys = Array.from(mockRedis.store.keys());
      expect(remainingKeys.some((k) => k.startsWith(`analytics:${TENANT_A}:`))).toBe(false);
      expect(remainingKeys.some((k) => k.startsWith(`analytics:${TENANT_B}:`))).toBe(true);

      // Next read for Tenant A is a fresh MISS showing updated spend; Tenant B stays HIT
      const afterA = await request(app).get('/analytics/limits').set('Authorization', `Bearer ${tokenA}`);
      expect(afterA.headers['x-cache']).toBe('MISS');
      expect(afterA.body.data.spent).toBe(35);

      const afterB = await request(app).get('/analytics/limits').set('Authorization', `Bearer ${tokenB}`);
      expect(afterB.headers['x-cache']).toBe('HIT');
    });
  });

  describe('Socket.IO usage:update tenant room isolation', () => {
    it('delivers usage:update only to sockets in the recording tenant room', async () => {
      const clientA = await connectSocketPollingClient(baseUrl, tokenA);
      const clientB = await connectSocketPollingClient(baseUrl, tokenB);

      try {
        const listenA = clientA.nextEvent(1500);
        const listenB = clientB.nextEvent(400);

        const recordRes = await request(app)
          .post('/analytics/usage')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({
            resource: 'compute',
            cost: 1850,
          });

        expect(recordRes.status).toBe(201);

        const [eventA, eventB] = await Promise.all([listenA, listenB]);

        expect(eventA).not.toBeNull();
        expect(eventA.event).toBe('usage:update');
        expect(eventA.payload).toMatchObject({
          orgId: TENANT_A,
          resource: 'compute',
          cost: 1850,
        });

        // Tenant B must not receive Tenant A's usage event
        expect(eventB).toBeNull();
      } finally {
        await clientA.close();
        await clientB.close();
      }
    });
  });
});
