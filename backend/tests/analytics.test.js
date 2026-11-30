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

    const TenantSettingsA = connA.model('TenantSettings');
    const TenantSettingsB = connB.model('TenantSettings');
    await TenantSettingsA.deleteMany({});
    await TenantSettingsB.deleteMany({});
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

  describe('GET /analytics/by-resource', () => {
    it('groups costs by resource, sorts descending, and computes percentages summing to ~100', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');

      await UsageEventA.create([
        { orgId: TENANT_A, resource: 'compute', cost: 5000, timestamp: now }, // $50.00 (50%)
        { orgId: TENANT_A, resource: 'api_calls', cost: 3000, timestamp: now }, // $30.00 (30%)
        { orgId: TENANT_A, resource: 'storage', cost: 1500, timestamp: now }, // $15.00 (15%)
        { orgId: TENANT_A, resource: 'bandwidth', cost: 500, timestamp: now }, // $5.00 (5%)
      ]);

      const res = await request(app)
        .get(`/analytics/by-resource?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const { labels, datasets, percentages } = res.body.data;

      // Sorted descending by cost
      expect(labels).toEqual(['compute', 'api_calls', 'storage', 'bandwidth']);
      expect(datasets[0].data).toEqual([50, 30, 15, 5]);

      // Check descending sort order
      for (let i = 1; i < datasets[0].data.length; i += 1) {
        expect(datasets[0].data[i - 1]).toBeGreaterThanOrEqual(datasets[0].data[i]);
      }

      // Percentages matching
      expect(percentages).toEqual([50, 30, 15, 5]);

      // Percentage total sums to 100
      const totalPct = percentages.reduce((sum, val) => sum + val, 0);
      expect(Math.round(totalPct)).toBe(100);
    });

    it('handles realistic non-round percentages that sum to ~100', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');

      await UsageEventA.create([
        { orgId: TENANT_A, resource: 'compute', cost: 3333, timestamp: now },
        { orgId: TENANT_A, resource: 'api_calls', cost: 3333, timestamp: now },
        { orgId: TENANT_A, resource: 'storage', cost: 3334, timestamp: now },
      ]);

      const res = await request(app)
        .get(`/analytics/by-resource?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      const { percentages } = res.body.data;
      const totalPct = percentages.reduce((sum, val) => sum + val, 0);
      expect(totalPct).toBeCloseTo(100, 1);
    });

    it('handles 0 spend gracefully without NaN or division by zero', async () => {
      const res = await request(app)
        .get('/analytics/by-resource')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.labels).toEqual([]);
      expect(res.body.data.datasets[0].data).toEqual([]);
      expect(res.body.data.percentages).toEqual([]);
    });

    it('rejects invalid range query parameter with 400', async () => {
      const res = await request(app)
        .get('/analytics/by-resource?range=10d')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('strictly isolates tenant data and ignores client orgId parameter', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const UsageEventB = connB.model('UsageEvent');
      const now = new Date('2026-11-28T12:00:00.000Z');

      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'compute',
        cost: 2000,
        timestamp: now,
      });

      await UsageEventB.create({
        orgId: TENANT_B,
        resource: 'storage',
        cost: 8000,
        timestamp: now,
      });

      // Tenant A attempts to spoof orgId=TENANT_B in query
      const resA = await request(app)
        .get(`/analytics/by-resource?orgId=${TENANT_B}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(resA.status).toBe(200);
      expect(resA.body.data.labels).toEqual(['compute']);
      expect(resA.body.data.datasets[0].data).toEqual([20]);
    });
  });

  describe('GET /analytics/limits', () => {
    it('returns 0 spend and full remaining budget when no usage exists this month', async () => {
      const TenantSettingsA = connA.model('TenantSettings');
      await TenantSettingsA.create({
        orgId: TENANT_A,
        monthlyLimit: 50000, // $500.00
      });

      const res = await request(app)
        .get('/analytics/limits')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        spent: 0,
        limit: 500,
        remaining: 500,
        percentUsed: 0,
      });
    });

    it('computes current calendar-month spend and remaining allowance accurately', async () => {
      const TenantSettingsA = connA.model('TenantSettings');
      const UsageEventA = connA.model('UsageEvent');

      await TenantSettingsA.create({
        orgId: TENANT_A,
        monthlyLimit: 50000, // $500.00
      });

      const now = new Date('2026-11-15T12:00:00.000Z');

      // Spend in current calendar month: 12500 cents ($125.00)
      await UsageEventA.create([
        { orgId: TENANT_A, resource: 'compute', cost: 7500, timestamp: new Date('2026-11-05T10:00:00.000Z') },
        { orgId: TENANT_A, resource: 'api_calls', cost: 5000, timestamp: new Date('2026-11-12T10:00:00.000Z') },
        // Spend in previous month (October) - must NOT be included
        { orgId: TENANT_A, resource: 'storage', cost: 9999, timestamp: new Date('2026-10-25T10:00:00.000Z') },
      ]);

      const res = await request(app)
        .get(`/analytics/limits?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        spent: 125,
        limit: 500,
        remaining: 375,
        percentUsed: 25,
      });
    });

    it('handles over-limit spend: remaining is 0 and percentUsed reflects overage', async () => {
      const TenantSettingsA = connA.model('TenantSettings');
      const UsageEventA = connA.model('UsageEvent');

      await TenantSettingsA.create({
        orgId: TENANT_A,
        monthlyLimit: 40000, // $400.00
      });

      const now = new Date('2026-11-20T12:00:00.000Z');

      // Spend is $600.00 (exceeds $400.00 limit)
      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'compute',
        cost: 60000,
        timestamp: new Date('2026-11-10T10:00:00.000Z'),
      });

      const res = await request(app)
        .get(`/analytics/limits?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        spent: 600,
        limit: 400,
        remaining: 0,
        percentUsed: 150,
      });
    });

    it('handles no limit configured and avoids division by zero', async () => {
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-20T12:00:00.000Z');

      // No TenantSettings record exists for TENANT_A
      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'api_calls',
        cost: 3500, // $35.00
        timestamp: new Date('2026-11-10T10:00:00.000Z'),
      });

      const res = await request(app)
        .get(`/analytics/limits?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        spent: 35,
        limit: null,
        remaining: null,
        percentUsed: 0,
      });
    });

    it('handles monthlyLimit configured as 0 and avoids division by zero', async () => {
      const TenantSettingsA = connA.model('TenantSettings');
      const UsageEventA = connA.model('UsageEvent');
      const now = new Date('2026-11-20T12:00:00.000Z');

      await TenantSettingsA.create({
        orgId: TENANT_A,
        monthlyLimit: 0,
      });

      await UsageEventA.create({
        orgId: TENANT_A,
        resource: 'storage',
        cost: 1500,
        timestamp: new Date('2026-11-10T10:00:00.000Z'),
      });

      const res = await request(app)
        .get(`/analytics/limits?toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        spent: 15,
        limit: null,
        remaining: null,
        percentUsed: 0,
      });
    });

    it('enforces tenant isolation and reads orgId only from verified token', async () => {
      const TenantSettingsA = connA.model('TenantSettings');
      const TenantSettingsB = connB.model('TenantSettings');
      const UsageEventA = connA.model('UsageEvent');
      const UsageEventB = connB.model('UsageEvent');
      const now = new Date('2026-11-20T12:00:00.000Z');

      await TenantSettingsA.create({ orgId: TENANT_A, monthlyLimit: 20000 }); // $200
      await TenantSettingsB.create({ orgId: TENANT_B, monthlyLimit: 80000 }); // $800

      await UsageEventA.create({ orgId: TENANT_A, resource: 'compute', cost: 5000, timestamp: now }); // $50
      await UsageEventB.create({ orgId: TENANT_B, resource: 'compute', cost: 40000, timestamp: now }); // $400

      // Query as Tenant A with malicious orgId=TENANT_B in query string
      const resA = await request(app)
        .get(`/analytics/limits?orgId=${TENANT_B}&toDate=${encodeURIComponent(now.toISOString())}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(resA.status).toBe(200);
      expect(resA.body.data.limit).toBe(200);
      expect(resA.body.data.spent).toBe(50);
      expect(resA.body.data.remaining).toBe(150);
    });
  });
});
