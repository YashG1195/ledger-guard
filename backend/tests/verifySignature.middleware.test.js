import { jest } from '@jest/globals';
import { createHash, generateKeyPairSync, sign } from 'crypto';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

jest.setTimeout(120_000);

function createControllableRedisMock() {
  const store = new Map();
  let failMode = false;

  const isExpired = (entry) => entry.expiresAt !== null && Date.now() > entry.expiresAt;

  return {
    store,
    status: 'ready',
    setFailMode(enabled) {
      failMode = enabled;
    },
    set: jest.fn(async (key, value, ...args) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');

      let nx = false;
      let pxMs = null;
      let exSec = null;

      for (let i = 0; i < args.length; i += 1) {
        const arg = String(args[i]).toUpperCase();
        if (arg === 'NX') nx = true;
        else if (arg === 'PX') pxMs = Number(args[i + 1]);
        else if (arg === 'EX') exSec = Number(args[i + 1]);
      }

      const existing = store.get(key);
      if (nx && existing && !isExpired(existing)) {
        return null;
      }

      const ttlMs = pxMs != null ? pxMs : exSec != null ? exSec * 1000 : null;
      store.set(key, {
        value,
        ttlSec: exSec,
        expiresAt: ttlMs != null ? Date.now() + ttlMs : null,
      });
      return 'OK';
    }),
    setex: jest.fn(async (key, sec, value) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      store.set(key, { value, ttlSec: sec, expiresAt: Date.now() + sec * 1000 });
      return 'OK';
    }),
    get: jest.fn(async (key) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      const e = store.get(key);
      return !e || isExpired(e) ? null : e.value;
    }),
    del: jest.fn(async (...keys) => {
      let count = 0;
      for (const k of keys) if (store.delete(k)) count += 1;
      return count;
    }),
    eval: jest.fn(async (_s, _n, key, argv) => {
      if (failMode) throw new Error('ECONNREFUSED: Redis unavailable');
      const e = store.get(key);
      if (!e || isExpired(e)) return 0;
      if (e.value === argv) {
        store.delete(key);
        return 1;
      }
      return 0;
    }),
  };
}

const mockRedis = createControllableRedisMock();

jest.unstable_mockModule('../src/config/redis.js', async () => ({
  getRedis: () => mockRedis,
  disconnectRedis: async () => {},
}));

const request = (await import('supertest')).default;
const { createApp } = await import('../src/app.js');
const { connectionManager } = await import('../src/db/connectionManager.js');
const { getTenantPublicKey } = await import('../src/crypto/keyRegistry.js');

function resolveKey(envVar, filename) {
  const p = process.env[envVar] ?? path.resolve('keys', filename);
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return readFileSync(path.resolve('backend', 'keys', filename), 'utf8');
  }
}

function mintToken(orgId, userId = `usr_${orgId}`) {
  const privateKey = resolveKey('JWT_PRIVATE_KEY_PATH', 'private.pem');
  return jwt.sign(
    { sub: userId, orgId, role: 'admin' },
    privateKey,
    { algorithm: 'RS256', expiresIn: '15m' }
  );
}

function createRsaKeyPair() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function signPayload(privateKeyPem, rawBody, timestamp) {
  const message = Buffer.concat([
    Buffer.from(`${timestamp}.`, 'utf8'),
    Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8'),
  ]);
  return sign('RSA-SHA256', message, privateKeyPem).toString('base64');
}

describe('verifySignatureMiddleware & POST /crypto/public-key', () => {
  let replSet;
  let app;
  let tokenA;
  let tokenA2;
  let tokenB;
  let tokenUnregistered;

  const TENANT_A = 'org_sig_alpha';
  const TENANT_B = 'org_sig_beta';
  const TENANT_UNREG = 'org_sig_unreg';

  const keyPairA = createRsaKeyPair();
  const keyPairA2 = createRsaKeyPair();
  const keyPairB = createRsaKeyPair();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const uri = replSet.getUri();
    process.env.MONGO_BASE_URI = uri;
    connectionManager.setTenantUri(TENANT_A, uri);
    connectionManager.setTenantUri(TENANT_B, uri);
    connectionManager.setTenantUri(TENANT_UNREG, uri);

    ({ app } = createApp());
    tokenA = mintToken(TENANT_A);
    tokenA2 = mintToken(TENANT_A, 'usr_sig_alpha_second');
    tokenB = mintToken(TENANT_B);
    tokenUnregistered = mintToken(TENANT_UNREG);

    const regA = await request(app)
      .post('/crypto/public-key')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publicKeyPem: keyPairA.publicKey });
    expect(regA.status).toBe(201);

    const regA2 = await request(app)
      .post('/crypto/public-key')
      .set('Authorization', `Bearer ${tokenA2}`)
      .send({ publicKeyPem: keyPairA2.publicKey });
    expect(regA2.status).toBe(201);

    const regB = await request(app)
      .post('/api/v1/crypto/public-key')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ publicKeyPem: keyPairB.publicKey });
    expect(regB.status).toBe(201);
  });

  afterAll(async () => {
    await connectionManager.disconnectAll();
    if (replSet) await replSet.stop();
  });

  beforeEach(() => {
    mockRedis.setFailMode(false);
    mockRedis.store.clear();
    jest.clearAllMocks();
  });

  it('keeps registered signing keys isolated by organization and user', async () => {
    await expect(getTenantPublicKey(TENANT_A, null, 'usr_sig_alpha_second')).resolves.toBe(keyPairA2.publicKey.trim());
    await expect(getTenantPublicKey(TENANT_A, null, `usr_${TENANT_A}`)).resolves.toBe(keyPairA.publicKey.trim());
  });

  it('registers a valid RSA public key via POST /crypto/public-key and rejects invalid keys', async () => {
    const weakPair = generateKeyPairSync('rsa', {
      modulusLength: 1024,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const badRes = await request(app)
      .post('/crypto/public-key')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publicKeyPem: weakPair.publicKey });

    expect(badRes.status).toBe(400);
    expect(badRes.body.success).toBe(false);
  });

  it('accepts a valid RSA-SHA256 signature and stores replay key in Redis with 5m TTL', async () => {
    const rawBody = '{\n  "amount" : 4500,\n  "currency" : "USD"\n}';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, rawBody, timestamp);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.orgId).toBe(TENANT_A);

    const expectedHash = createHash('sha256').update(signature).digest('hex');
    const expectedKey = `sig:${TENANT_A}:${expectedHash}`;

    expect(mockRedis.set).toHaveBeenCalledWith(expectedKey, '1', 'EX', 300, 'NX');
    expect(mockRedis.store.has(expectedKey)).toBe(true);
    expect(mockRedis.store.get(expectedKey).ttlSec).toBe(300);
  });

  it('does not require signatures on GET routes under /ledger/*', async () => {
    const res = await request(app)
      .get('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('returns 400 when X-Signature or X-Timestamp header is missing', async () => {
    const rawBody = JSON.stringify({ amount: 1000 });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, rawBody, timestamp);

    const missingSig = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(missingSig.status).toBe(400);
    expect(missingSig.body.error.code).toBe('MISSING_SIGNATURE_HEADERS');

    const missingTs = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(missingTs.status).toBe(400);
    expect(missingTs.body.error.code).toBe('MISSING_SIGNATURE_HEADERS');
  });

  it('rejects requests when the body is modified after signing with generic 401', async () => {
    const originalBody = JSON.stringify({ amount: 1000, currency: 'USD' });
    const tamperedBody = JSON.stringify({ amount: 99999, currency: 'USD' });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, originalBody, timestamp);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(tamperedBody);

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid request signature');
  });

  it('rejects expired timestamps (> 5 minutes old) with generic 401', async () => {
    const rawBody = JSON.stringify({ amount: 1200 });
    const expiredTs = String(Math.floor(Date.now() / 1000) - 305); // 5m 5s ago
    const signature = signPayload(keyPairA.privateKey, rawBody, expiredTs);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', expiredTs)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid request signature');
  });

  it('rejects future timestamps (> 30 seconds ahead) with generic 401', async () => {
    const rawBody = JSON.stringify({ amount: 1200 });
    const futureTs = String(Math.floor(Date.now() / 1000) + 45); // 45s in future
    const signature = signPayload(keyPairA.privateKey, rawBody, futureTs);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', futureTs)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid request signature');
  });

  it('rejects replayed requests with 409 when the same signature is sent twice', async () => {
    const rawBody = JSON.stringify({ amount: 2200, currency: 'USD' });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, rawBody, timestamp);

    const first = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(first.status).toBe(201);

    const replay = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(replay.status).toBe(409);
    expect(replay.body.error.code).toBe('REPLAY_DETECTED');
  });

  it('rejects cross-tenant key misuse (Tenant B signing for Tenant A) with generic 401', async () => {
    const rawBody = JSON.stringify({ amount: 3300, currency: 'USD' });
    const timestamp = String(Math.floor(Date.now() / 1000));
    // Signed using Tenant B's private key, submitted with Tenant A's JWT (and even spoofed header)
    const signatureFromB = signPayload(keyPairB.privateKey, rawBody, timestamp);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('x-tenant-id', TENANT_B)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signatureFromB)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid request signature');
  });

  it('returns identical generic 401 message when tenant has no registered public key', async () => {
    const rawBody = JSON.stringify({ amount: 500 });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, rawBody, timestamp);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenUnregistered}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid request signature');
  });

  it('fails closed with 503 when Redis is down for state-changing requests', async () => {
    const rawBody = JSON.stringify({ amount: 1800 });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signPayload(keyPairA.privateKey, rawBody, timestamp);

    mockRedis.setFailMode(true);

    const res = await request(app)
      .post('/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', timestamp)
      .set('X-Signature', signature)
      .set('Content-Type', 'application/json')
      .send(rawBody);

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });
});
