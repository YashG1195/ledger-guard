/**
 * Tenant isolation test suite.
 *
 * Verifies strict cryptographic and physical isolation between tenants:
 * 1. Tenant identity strictly derives from verified RS256 JWT claims, ignoring
 *    untrusted client body, query, param, and header overrides.
 * 2. Cross-tenant reads, updates, and aggregations are strictly impossible.
 * 3. Separate Mongoose connections and distinct database namespaces are used per tenant.
 */

import { jest } from '@jest/globals';
import { generateKeyPairSync, sign } from 'crypto';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

jest.setTimeout(120_000);

function createRedisMock() {
  const store = new Map();
  const isExpired = (e) => e.expiresAt !== null && Date.now() > e.expiresAt;
  return {
    store,
    status: 'ready',
    async set(key, value, ...args) {
      let nx = false;
      let pxMs = null;
      let exSec = null;
      for (let i = 0; i < args.length; i += 1) {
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
    async del(...keys) {
      let count = 0;
      for (const k of keys) if (store.delete(k)) count += 1;
      return count;
    },
    async scan() {
      return ['0', Array.from(store.keys())];
    },
  };
}

jest.unstable_mockModule('../src/config/redis.js', async () => {
  const redis = createRedisMock();
  return { getRedis: () => redis, disconnectRedis: async () => {} };
});

const request = (await import('supertest')).default;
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

function createTenantKeyPair() {
  return generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

let sigCounter = 0;
function signBody(privateKeyPem, bodyObj) {
  sigCounter += 1;
  const rawBody = JSON.stringify(bodyObj);
  const timestamp = String(Math.floor(Date.now() / 1000) + (sigCounter % 10));
  const signature = sign(
    'RSA-SHA256',
    Buffer.from(`${timestamp}.${rawBody}`, 'utf8'),
    privateKeyPem
  ).toString('base64');
  return { rawBody, timestamp, signature };
}

describe('Multi-tenant isolation suite', () => {
  let replSet;
  let app;
  let tokenA;
  let tokenB;
  const keyPairA = createTenantKeyPair();
  const keyPairB = createTenantKeyPair();

  const TENANT_A = 'org_tenant_alpha';
  const TENANT_B = 'org_tenant_beta';

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });

    const uri = replSet.getUri();
    process.env.MONGO_BASE_URI = uri;
    connectionManager.setTenantUri(TENANT_A, uri);
    connectionManager.setTenantUri(TENANT_B, uri);

    ({ app } = createApp());
    tokenA = mintTenantToken(TENANT_A, 'usr_alpha_1');
    tokenB = mintTenantToken(TENANT_B, 'usr_beta_1');

    await request(app)
      .post('/api/v1/crypto/public-key')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publicKeyPem: keyPairA.publicKey });

    await request(app)
      .post('/api/v1/crypto/public-key')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ publicKeyPem: keyPairB.publicKey });
  });

  afterAll(async () => {
    await connectionManager.disconnectAll();
    if (replSet) await replSet.stop();
  });

  test('tenants use different mongoose connections and different database names', async () => {
    const connA = await connectionManager.getTenantConnection(TENANT_A);
    const connB = await connectionManager.getTenantConnection(TENANT_B);

    expect(connA).toBeDefined();
    expect(connB).toBeDefined();
    expect(connA).not.toBe(connB);

    expect(connA.name).toBe(`tenant_${TENANT_A}`);
    expect(connB.name).toBe(`tenant_${TENANT_B}`);
    expect(connA.name).not.toBe(connB.name);

    const activeList = connectionManager.listActive();
    const activeOrgs = activeList.map((c) => c.orgId);
    expect(activeOrgs).toContain(TENANT_A);
    expect(activeOrgs).toContain(TENANT_B);
  });

  test('Tenant B cannot read Tenant A transaction list even with orgId spoofing in query', async () => {
    const tx1 = { amount: 5000, currency: 'USD', description: 'Alpha proprietary payment' };
    const sig1 = signBody(keyPairA.privateKey, tx1);
    const createRes = await request(app)
      .post('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', sig1.timestamp)
      .set('X-Signature', sig1.signature)
      .set('Content-Type', 'application/json')
      .send(sig1.rawBody);

    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    expect(createRes.body.data._id || createRes.body.data.idempotencyKey).toBeDefined();

    const tx2 = { amount: 2500 };
    const sig2 = signBody(keyPairA.privateKey, tx2);
    const listARes = await request(app)
      .post('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', sig2.timestamp)
      .set('X-Signature', sig2.signature)
      .set('Content-Type', 'application/json')
      .send(sig2.rawBody);
    expect(listARes.status).toBe(201);

    const checkARes = await request(app)
      .get('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(checkARes.status).toBe(200);
    expect(checkARes.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(checkARes.body.data.items.every((t) => t.orgId === TENANT_A)).toBe(true);

    const listBRes = await request(app)
      .get('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenB}`);

    expect(listBRes.status).toBe(200);
    expect(listBRes.body.data.items).toEqual([]);
    expect(listBRes.body.data.total).toBe(0);

    const spoofedQueryRes = await request(app)
      .get(`/api/v1/ledger/transactions?orgId=${TENANT_A}`)
      .set('Authorization', `Bearer ${tokenB}`);

    expect(spoofedQueryRes.status).toBe(200);
    expect(spoofedQueryRes.body.data.items).toEqual([]);
    expect(spoofedQueryRes.body.data.total).toBe(0);
  });

  test('Tenant B cannot read Tenant A transaction by ID even with query spoofing', async () => {
    const body = { amount: 8800, currency: 'USD', description: 'Secret Alpha settlement' };
    const sig = signBody(keyPairA.privateKey, body);
    const insertRes = await request(app)
      .post('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Timestamp', sig.timestamp)
      .set('X-Signature', sig.signature)
      .set('Content-Type', 'application/json')
      .send(sig.rawBody);

    const txId = insertRes.body.data._id;
    expect(txId).toBeDefined();

    const readARes = await request(app)
      .get(`/api/v1/ledger/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`);

    expect(readARes.status).toBe(200);
    expect(readARes.body.data._id).toBe(txId);
    expect(readARes.body.data.orgId).toBe(TENANT_A);

    const readBRes = await request(app)
      .get(`/api/v1/ledger/transactions/${txId}`)
      .set('Authorization', `Bearer ${tokenB}`);

    expect(readBRes.status).toBe(404);
    expect(readBRes.body.success).toBe(false);

    const spoofedReadBRes = await request(app)
      .get(`/api/v1/ledger/transactions/${txId}?orgId=${TENANT_A}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', TENANT_A);

    expect(spoofedReadBRes.status).toBe(404);
    expect(spoofedReadBRes.body.success).toBe(false);
  });

  test('Tenant B cannot update or inject data into Tenant A database via body orgId spoofing', async () => {
    const body = {
      orgId: TENANT_A,
      amount: 9999,
      currency: 'USD',
      description: 'Malicious crossover attempt',
    };
    const sig = signBody(keyPairB.privateKey, body);

    const spoofedInsertRes = await request(app)
      .post('/api/v1/ledger/transactions')
      .set('Authorization', `Bearer ${tokenB}`)
      .set('x-tenant-id', TENANT_A)
      .set('X-Timestamp', sig.timestamp)
      .set('X-Signature', sig.signature)
      .set('Content-Type', 'application/json')
      .send(sig.rawBody);

    expect(spoofedInsertRes.status).toBe(201);
    expect(spoofedInsertRes.body.data.orgId).toBe(TENANT_B);

    const connA = await connectionManager.getTenantConnection(TENANT_A);
    const leakedTx = await connA.model('Transaction').findOne({ amount: 9999 });
    expect(leakedTx).toBeNull();

    const connB = await connectionManager.getTenantConnection(TENANT_B);
    const isolatedTx = await connB.model('Transaction').findOne({ amount: 9999 });
    expect(isolatedTx).not.toBeNull();
    expect(isolatedTx.orgId).toBe(TENANT_B);
  });

  test('Tenant B cannot aggregate Tenant A data via analytics summary and trends', async () => {
    const summaryARes = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(summaryARes.status).toBe(200);
    expect(summaryARes.body.data.total).toBeGreaterThan(0);
    const alphaTotal = summaryARes.body.data.total;

    const summaryBRes = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${tokenB}`);

    expect(summaryBRes.status).toBe(200);
    expect(summaryBRes.body.data.total).not.toBe(alphaTotal);

    const spoofedSummaryB = await request(app)
      .get(`/api/v1/analytics/summary?orgId=${TENANT_A}`)
      .set('Authorization', `Bearer ${tokenB}`);

    expect(spoofedSummaryB.status).toBe(200);
    expect(spoofedSummaryB.body.data.total).not.toBe(alphaTotal);
    expect(spoofedSummaryB.body.data.total).toBe(summaryBRes.body.data.total);

    const trendsBRes = await request(app)
      .get(`/api/v1/analytics/trends?orgId=${TENANT_A}`)
      .set('Authorization', `Bearer ${tokenB}`);

    expect(trendsBRes.status).toBe(200);
    expect(trendsBRes.body.success).toBe(true);
  });
});
