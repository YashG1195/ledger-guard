import { Writable } from 'node:stream';
import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { createLogger } from '../src/utils/logger.js';
import {
  runWithTraceContext,
  getTraceId,
  setTraceTenantId,
  getTraceTenantId,
} from '../src/utils/traceContext.js';
import { requestIdMiddleware } from '../src/utils/requestId.js';
import { createTenantRateLimiter } from '../src/gateway/rateLimiter.js';

function createMemoryLogStream() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      const text = chunk.toString('utf8').trim();
      if (text) {
        for (const line of text.split('\n')) {
          lines.push(JSON.parse(line));
        }
      }
      callback();
    },
  });
  return { stream, lines };
}

describe('Trace Context (AsyncLocalStorage) & Pino Log Redaction', () => {
  it('propagates traceId and tenantId automatically across async boundaries via AsyncLocalStorage', async () => {
    const { stream, lines } = createMemoryLogStream();
    const testLogger = createLogger(stream, 'info');

    async function simulateGateway() {
      await Promise.resolve();
      setTraceTenantId('org_trace_42');
      testLogger.info({ step: 'gateway.auth', durationMs: 1.5 }, 'gateway step');
    }

    async function simulateTenantDbAndLock() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      testLogger.info({ step: 'tenant.db', durationMs: 3.1 }, 'tenant db step');
      testLogger.info({ step: 'redis.lock.acquire', durationMs: 0.9 }, 'redis lock step');
    }

    await runWithTraceContext({ traceId: 'trace-uuid-1234', tenantId: null }, async () => {
      await simulateGateway();
      await simulateTenantDbAndLock();
      expect(getTraceId()).toBe('trace-uuid-1234');
      expect(getTraceTenantId()).toBe('org_trace_42');
    });

    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({
      traceId: 'trace-uuid-1234',
      tenantId: 'org_trace_42',
      step: 'gateway.auth',
      durationMs: 1.5,
    });
    expect(lines[1]).toMatchObject({
      traceId: 'trace-uuid-1234',
      tenantId: 'org_trace_42',
      step: 'tenant.db',
    });
    expect(lines[2]).toMatchObject({
      traceId: 'trace-uuid-1234',
      tenantId: 'org_trace_42',
      step: 'redis.lock.acquire',
    });
  });

  it('redacts tokens, signatures, private keys, PII emails, and amounts from logs', () => {
    const { stream, lines } = createMemoryLogStream();
    const testLogger = createLogger(stream, 'info');

    testLogger.info(
      {
        tenantId: 'org_safe_1',
        token: 'eyJhbGciOiJSUzI1NiJ9.secret',
        authorization: 'Bearer secret-jwt',
        signature: 'base64-rsa-signature',
        signatureB64: 'base64-sig-b64',
        privateKey: '-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----',
        privateKeyPem: '-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----',
        email: 'alice@example.com',
        amount: 9950,
        nested: {
          token: 'nested-secret',
          amount: 1200,
          privateKey: 'nested-key',
        },
        req: {
          headers: {
            authorization: 'Bearer header-secret',
            'x-signature': 'header-sig',
          },
        },
      },
      'sensitive payload attempt'
    );

    expect(lines).toHaveLength(1);
    const entry = lines[0];
    expect(entry.tenantId).toBe('org_safe_1');
    expect(entry.token).toBe('[REDACTED]');
    expect(entry.authorization).toBe('[REDACTED]');
    expect(entry.signature).toBe('[REDACTED]');
    expect(entry.signatureB64).toBe('[REDACTED]');
    expect(entry.privateKey).toBe('[REDACTED]');
    expect(entry.privateKeyPem).toBe('[REDACTED]');
    expect(entry.email).toBe('[REDACTED]');
    expect(entry.amount).toBe('[REDACTED]');
    expect(entry.nested.token).toBe('[REDACTED]');
    expect(entry.nested.amount).toBe('[REDACTED]');
    expect(entry.nested.privateKey).toBe('[REDACTED]');
    expect(entry.req.headers.authorization).toBe('[REDACTED]');
    expect(entry.req.headers['x-signature']).toBe('[REDACTED]');
  });

  it('assigns a UUID traceId per request and returns it in X-Trace-Id / X-Request-Id', async () => {
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/ping', (_req, res) => {
      res.json({ traceId: getTraceId() });
    });

    const res = await request(app).get('/ping');
    expect(res.status).toBe(200);
    expect(res.body.traceId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(res.headers['x-trace-id']).toBe(res.body.traceId);
    expect(res.headers['x-request-id']).toBe(res.body.traceId);
  });
});

describe('Per-Tenant Rate Limiter', () => {
  function createInMemoryRateLimitStore() {
    const counts = new Map();
    return {
      async increment(key) {
        const next = (counts.get(key) || 0) + 1;
        counts.set(key, next);
        return {
          totalHits: next,
          resetTime: new Date(Date.now() + 60_000),
        };
      },
      async decrement(key) {
        const curr = counts.get(key) || 0;
        counts.set(key, Math.max(0, curr - 1));
      },
      async resetKey(key) {
        counts.delete(key);
      },
    };
  }

  it('throttles only the tenant exceeding the quota without affecting other tenants on the same IP', async () => {
    const limiter = createTenantRateLimiter({
      windowMs: 60_000,
      max: 2,
      store: createInMemoryRateLimitStore(),
    });

    const app = express();
    app.use((req, _res, next) => {
      req.tenant = { orgId: req.headers['x-test-org'] };
      next();
    });
    app.use(limiter);
    app.get('/resource', (req, res) => res.json({ orgId: req.tenant.orgId }));

    // Tenant A uses 2 allowed requests, 3rd returns 429
    const a1 = await request(app).get('/resource').set('x-test-org', 'org_limit_a');
    const a2 = await request(app).get('/resource').set('x-test-org', 'org_limit_a');
    const a3 = await request(app).get('/resource').set('x-test-org', 'org_limit_a');

    expect(a1.status).toBe(200);
    expect(a2.status).toBe(200);
    expect(a3.status).toBe(429);
    expect(a3.body.error.code).toBe('RATE_LIMITED');

    // Tenant B on the same server/IP still succeeds
    const b1 = await request(app).get('/resource').set('x-test-org', 'org_limit_b');
    expect(b1.status).toBe(200);
    expect(b1.body.orgId).toBe('org_limit_b');
  });

  it('passes through gracefully when Redis store throws (passOnStoreError)', async () => {
    const failingRedis = {
      status: 'ready',
      call: jest.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    };

    const limiter = createTenantRateLimiter({
      windowMs: 60_000,
      max: 1,
      getRedis: () => failingRedis,
    });

    const app = express();
    app.use((req, _res, next) => {
      req.tenant = { orgId: 'org_redis_down' };
      next();
    });
    app.use(limiter);
    app.get('/resource', (_req, res) => res.json({ ok: true }));

    const res = await request(app).get('/resource');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
