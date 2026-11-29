import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'fs';
import path from 'path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectionManager } from '../src/db/connectionManager.js';

jest.setTimeout(120_000);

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

describe('GET /analytics/usage', () => {
  let replSet;
  let app;
  let tokenA;
  let tokenB;
  let connA;
  let connB;

  const TENANT_A = 'org_analytics_a';
  const TENANT_B = 'org_analytics_b';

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

    ({ app } = createApp());
  });

  afterAll(async () => {
    await connectionManager.disconnectAll();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    const UsageEventA = connA.model('UsageEvent');
    const UsageEventB = connB.model('UsageEvent');
    await UsageEventA.deleteMany({});
    await UsageEventB.deleteMany({});
  });

  describe('Validation & Defaults', () => {
    it('defaults to range=30d and granularity=day when query params are omitted', async () => {
      const res = await request(app)
        .get('/analytics/usage')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.labels).toHaveLength(30);
      expect(res.body.data.datasets).toHaveLength(1);
      expect(res.body.data.datasets[0].label).toBe('Usage');
      expect(res.body.data.datasets[0].data).toHaveLength(30);
    });

    it('works on /api/v1/analytics/usage as well', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/usage')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.labels).toHaveLength(30);
    });

    it('rejects invalid range param with 400', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=15d')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects invalid granularity param with 400', async () => {
      const res = await request(app)
        .get('/analytics/usage?granularity=hourly')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('requires authentication and rejects missing token', async () => {
      const res = await request(app).get('/analytics/usage');
      expect(res.status).toBe(401);
    });
  });

  describe('Range options with day granularity', () => {
    it('returns 7 daily buckets for range=7d&granularity=day', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=7d&granularity=day')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels).toHaveLength(7);
      expect(res.body.data.datasets[0].data).toHaveLength(7);
    });

    it('returns 30 daily buckets for range=30d&granularity=day', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=30d&granularity=day')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels).toHaveLength(30);
      expect(res.body.data.datasets[0].data).toHaveLength(30);
    });

    it('returns 90 daily buckets for range=90d&granularity=day', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=90d&granularity=day')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels).toHaveLength(90);
      expect(res.body.data.datasets[0].data).toHaveLength(90);
    });
  });

  describe('Granularity options (week and month)', () => {
    it('supports granularity=week across range=7d', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=7d&granularity=week')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.datasets[0].data.length).toBe(res.body.data.labels.length);
    });

    it('supports granularity=week across range=30d', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=30d&granularity=week')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels.length).toBeGreaterThanOrEqual(4);
      expect(res.body.data.datasets[0].data.length).toBe(res.body.data.labels.length);
    });

    it('supports granularity=week across range=90d', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=90d&granularity=week')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels.length).toBeGreaterThanOrEqual(12);
      expect(res.body.data.datasets[0].data.length).toBe(res.body.data.labels.length);
    });

    it('supports granularity=month across range=30d', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=30d&granularity=month')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.datasets[0].data.length).toBe(res.body.data.labels.length);
    });

    it('supports granularity=month across range=90d', async () => {
      const res = await request(app)
        .get('/analytics/usage?range=90d&granularity=month')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels.length).toBeGreaterThanOrEqual(3);
      expect(res.body.data.datasets[0].data.length).toBe(res.body.data.labels.length);
    });
  });

  describe('Gap Filling and Currency Conversion', () => {
    it('fills missing days with 0 and converts integer cents to dollars', async () => {
      const UsageEventA = connA.model('UsageEvent');

      // Use a fixed reference date so buckets are deterministic
      const toDate = '2026-11-28T23:59:59.000Z';

      // Insert an event on day 2 (Nov 24) with cost 2550 cents ($25.50)
      // and day 5 (Nov 27) with cost 1000 cents ($10.00)
      await UsageEventA.create([
        {
          orgId: TENANT_A,
          resource: 'api_calls',
          cost: 2550,
          timestamp: new Date('2026-11-24T10:00:00.000Z'),
        },
        {
          orgId: TENANT_A,
          resource: 'storage',
          cost: 1000,
          timestamp: new Date('2026-11-27T14:30:00.000Z'),
        },
      ]);

      const res = await request(app)
        .get(`/analytics/usage?range=7d&granularity=day&toDate=${encodeURIComponent(toDate)}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      const { labels, datasets } = res.body.data;
      expect(labels).toEqual([
        '2026-11-22',
        '2026-11-23',
        '2026-11-24',
        '2026-11-25',
        '2026-11-26',
        '2026-11-27',
        '2026-11-28',
      ]);

      // Missing days filled with 0, matching days converted from cents to dollars
      expect(datasets[0].data).toEqual([0, 0, 25.5, 0, 0, 10, 0]);
    });

    it('aggregates multiple events occurring in the same bucket', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const toDate = '2026-11-28T23:59:59.000Z';

      await UsageEventA.create([
        {
          orgId: TENANT_A,
          resource: 'compute',
          cost: 1500, // $15.00
          timestamp: new Date('2026-11-25T08:00:00.000Z'),
        },
        {
          orgId: TENANT_A,
          resource: 'bandwidth',
          cost: 750, // $7.50
          timestamp: new Date('2026-11-25T16:00:00.000Z'),
        },
      ]);

      const res = await request(app)
        .get(`/analytics/usage?range=7d&granularity=day&toDate=${encodeURIComponent(toDate)}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      const dayIndex = res.body.data.labels.indexOf('2026-11-25');
      expect(dayIndex).toBeGreaterThan(-1);
      expect(res.body.data.datasets[0].data[dayIndex]).toBe(22.5);
    });
  });

  describe('Tenant Isolation', () => {
    it('ensures Tenant B events do not cross over into Tenant A usage', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const UsageEventB = connB.model('UsageEvent');

      const toDate = '2026-11-28T23:59:59.000Z';

      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'api_calls',
        cost: 500, // $5.00
        timestamp: new Date('2026-11-26T12:00:00.000Z'),
      });

      await UsageEventB.create({
        orgId: TENANT_B,
        resource: 'api_calls',
        cost: 9900, // $99.00
        timestamp: new Date('2026-11-26T12:00:00.000Z'),
      });

      // Query as Tenant A
      const resA = await request(app)
        .get(`/analytics/usage?range=7d&granularity=day&toDate=${encodeURIComponent(toDate)}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(resA.status).toBe(200);
      const indexA = resA.body.data.labels.indexOf('2026-11-26');
      expect(resA.body.data.datasets[0].data[indexA]).toBe(5);

      // Query as Tenant B
      const resB = await request(app)
        .get(`/analytics/usage?range=7d&granularity=day&toDate=${encodeURIComponent(toDate)}`)
        .set('Authorization', `Bearer ${tokenB}`);

      expect(resB.status).toBe(200);
      const indexB = resB.body.data.labels.indexOf('2026-11-26');
      expect(resB.body.data.datasets[0].data[indexB]).toBe(99);
    });
  });
});
