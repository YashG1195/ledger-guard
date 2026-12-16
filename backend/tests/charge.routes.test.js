/**
 * HTTP smoke tests for POST /api/v1/ledger/charge.
 *
 * Uses jest.unstable_mockModule to intercept the connectionManager so no
 * live MongoDB or Redis is needed. ESM mock hoisting requires all imports
 * to be dynamic (after the mock declaration).
 */

import { jest } from '@jest/globals';
import { generateKeyPairSync, sign } from 'crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { signRequest: signWithNodeClient } = require('../../clients/sign.node.js');

// Fake in-process Redis store supporting NX, PX, EX
function makeRedisStore() {
  const store = new Map();
  const isExpired = (e) => e.expiresAt !== null && Date.now() > e.expiresAt;
  return {
    store,
    async set(key, value, ...args) {
      let nx = false;
      let pxMs = null;
      let exSec = null;
      for (let i = 0; i < args.length; i++) {
        const a = String(args[i]).toUpperCase();
        if (a === 'NX') nx = true;
        else if (a === 'PX') pxMs = Number(args[i + 1]);
        else if (a === 'EX') exSec = Number(args[i + 1]);
      }
      const existing = store.get(key);
      if (nx && existing && !isExpired(existing)) return null;
      const ttlMs = pxMs != null ? pxMs : exSec != null ? exSec * 1000 : null;
      store.set(key, { value, expiresAt: ttlMs != null ? Date.now() + ttlMs : null });
      return 'OK';
    },
    async setex(key, sec, value) {
      store.set(key, { value, expiresAt: Date.now() + sec * 1000 });
      return 'OK';
    },
    async get(key) {
      const e = store.get(key);
      return !e || isExpired(e) ? null : e.value;
    },
    async eval(_s, _n, key, argv) {
      const e = store.get(key);
      if (!e || isExpired(e)) return 0;
      if (e.value === argv) { store.delete(key); return 1; }
      return 0;
    },
  };
}

// Mock ioredis config so no real Redis connection is opened
jest.unstable_mockModule('../src/config/redis.js', async () => {
  const redis = makeRedisStore();
  return { getRedis: () => redis, disconnectRedis: async () => {} };
});

const tenantSettingsStore = new Map();

// Mock connectionManager so no real Mongo connection is opened
jest.unstable_mockModule('../src/db/connectionManager.js', async () => {
  const fakeConn = {
    models: {
      TenantSettings: {
        findOneAndUpdate: (filter, update) => ({
          lean: async () => {
            const existing = tenantSettingsStore.get(filter.orgId) || {
              orgId: filter.orgId,
              monthlyLimit: 0,
              publicKeys: [],
            };
            const matchingKey = existing.publicKeys?.find((key) => key.userId === filter['publicKeys.userId']);
            if (filter['publicKeys.userId'] && !matchingKey) return null;

            const updated = { ...existing, ...update.$set };
            if (update.$push?.publicKeys) {
              updated.publicKeys = [...(existing.publicKeys || []), update.$push.publicKeys];
            }
            for (const [path, value] of Object.entries(update.$set || {})) {
              if (path.startsWith('publicKeys.$.')) {
                const field = path.slice('publicKeys.$.'.length);
                updated.publicKeys = existing.publicKeys.map((key) => key.userId === filter['publicKeys.userId'] ? { ...key, [field]: value } : key);
              }
            }
            tenantSettingsStore.set(filter.orgId, updated);
            return updated;
          },
        }),
        findOne: (filter) => ({
          lean: async () => tenantSettingsStore.get(filter.orgId) || null,
        }),
      },
    },
    model: () => ({}),
    readyState: 1,
  };
  return {
    connectionManager: {
      getTenantConnection: async () => fakeConn,
      disconnectAll: async () => {},
      listActive: () => [],
    },
    tenantContext: (req, _res, next) => {
      req.db = fakeConn;
      req.models = fakeConn.models;
      next();
    },
  };
});

// All imports must be dynamic (after mocks above) for ESM mock hoisting to work
const { createApp } = await import('../src/app.js');
const { readFileSync } = await import('fs');
const path = await import('path');
const jwt = (await import('jsonwebtoken')).default;
const request = (await import('supertest')).default;

function resolveKey(envVar, filename) {
  const p = process.env[envVar] ?? path.default.resolve('keys', filename);
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return readFileSync(path.default.resolve('backend', 'keys', filename), 'utf8');
  }
}

function mintToken(overrides = {}) {
  const privateKey = resolveKey('JWT_PRIVATE_KEY_PATH', 'private.pem');
  return jwt.sign(
    { sub: 'usr-charge-test', orgId: 'org_charge_test', role: 'billing_manager', ...overrides },
    privateKey,
    { algorithm: 'RS256', expiresIn: '15m' },
  );
}

const tenantKeyPair = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function signRequest(bodyObj, tsOffsetSec = 0) {
  const rawBody = JSON.stringify(bodyObj);
  const timestamp = String(Math.floor(Date.now() / 1000) + tsOffsetSec);
  const signature = sign(
    'RSA-SHA256',
    Buffer.from(`${timestamp}.${rawBody}`, 'utf8'),
    tenantKeyPair.privateKey
  ).toString('base64');
  return { rawBody, timestamp, signature };
}

let app;
let token;

beforeAll(async () => {
  ({ app } = createApp());
  token = mintToken();

  await request(app)
    .post('/api/v1/crypto/public-key')
    .set('Authorization', `Bearer ${token}`)
    .send({ publicKeyPem: tenantKeyPair.publicKey });
});

describe('POST /api/v1/ledger/charge', () => {
  test('returns 401 when Authorization header is missing', async () => {
    const res = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Idempotency-Key', 'test-key-no-auth')
      .send({ amount: 50 });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  test('returns 400 when Idempotency-Key header is missing', async () => {
    const payload = { amount: 50, currency: 'USD' };
    const { rawBody, timestamp, signature } = signRequest(payload);

    const res = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('MISSING_IDEMPOTENCY_KEY');
  });

  test('returns 400 when Idempotency-Key header is blank', async () => {
    const payload = { amount: 50 };
    const { rawBody, timestamp, signature } = signRequest(payload, 1);

    const res = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', '   ')
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('MISSING_IDEMPOTENCY_KEY');
  });

  test('returns 201 and a transaction on a valid first request', async () => {
    const payload = { amount: 99.99, currency: 'USD', description: 'Pro plan' };
    const { rawBody, timestamp, signature } = signRequest(payload, 2);

    const res = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'valid-charge-key-001')
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.transactionId).toBeDefined();
    expect(res.body.data.status).toBe('completed');
    expect(res.body.data.amount).toBe(9999); // minor units
    expect(res.headers['idempotency-replayed']).toBe('false');
  });

  test('accepts a Node-client signature and rejects a tampered request body', async () => {
    const rawBody = JSON.stringify({ amount: 42, currency: 'USD' });
    const signed = signWithNodeClient({ body: rawBody, privateKeyPem: tenantKeyPair.privateKey });
    const valid = await request(app)
      .post('/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'node-client-valid-charge')
      .set('Content-Type', 'application/json')
      .set(signed.headers)
      .send(signed.rawBody);

    expect(valid.status).toBe(201);
    expect(valid.body.success).toBe(true);

    const tamperedBody = JSON.stringify({ amount: 43, currency: 'USD' });
    const tampered = await request(app)
      .post('/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'node-client-tampered-charge')
      .set('Content-Type', 'application/json')
      .set(signed.headers)
      .send(tamperedBody);

    expect(tampered.status).toBe(401);
    expect(tampered.body.error.code).toBe('UNAUTHORIZED');
  });

  test('replays the original result on a duplicate request with fresh signature', async () => {
    const idemKey = 'valid-charge-key-002';
    const payload = { amount: 25, currency: 'EUR' };

    const sig1 = signRequest(payload, 3);
    const first = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idemKey)
      .set('X-Timestamp', sig1.timestamp)
      .set('X-Signature', sig1.signature)
      .set('Content-Type', 'application/json')
      .send(sig1.rawBody);

    expect(first.status).toBe(201);
    const originalTxId = first.body.data.transactionId;

    const sig2 = signRequest(payload, 4);
    const second = await request(app)
      .post('/api/v1/ledger/charge')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idemKey)
      .set('X-Timestamp', sig2.timestamp)
      .set('X-Signature', sig2.signature)
      .set('Content-Type', 'application/json')
      .send(sig2.rawBody);

    expect(second.status).toBe(200); // replay → 200
    expect(second.body.data.transactionId).toBe(originalTxId);
    expect(second.headers['idempotency-replayed']).toBe('true');
  });
});
