import request from 'supertest';
import { createApp } from '../src/app.js';

describe('GET /health', () => {
  let app;

  beforeAll(() => {
    ({ app } = createApp());
    app.set('healthProbes', {
      checkRedis: async () => ({ status: 'up', latencyMs: 1.2 }),
      checkMongo: async () => ({ status: 'up', latencyMs: 2.4, activeTenants: 1 }),
    });
  });

  it('responds 200 with ok status and up checks when Redis and Mongo are reachable', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.error).toBeNull();
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.checks.redis.status).toBe('up');
    expect(res.body.data.checks.mongo.status).toBe('up');
  });

  it('responds 503 with degraded status when Redis or Mongo is unreachable', async () => {
    app.set('healthProbes', {
      checkRedis: async () => ({ status: 'down', latencyMs: 5, error: 'ECONNREFUSED' }),
      checkMongo: async () => ({ status: 'up', latencyMs: 2, activeTenants: 0 }),
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe('degraded');
    expect(res.body.data.checks.redis.status).toBe('down');
    expect(res.body.data.checks.mongo.status).toBe('up');
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');

    // Restore healthy probes for remaining tests
    app.set('healthProbes', {
      checkRedis: async () => ({ status: 'up', latencyMs: 1.2 }),
      checkMongo: async () => ({ status: 'up', latencyMs: 2.4, activeTenants: 1 }),
    });
  });

  it('includes X-Request-Id and X-Trace-Id headers in the response', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-trace-id']).toBe(res.headers['x-request-id']);
  });

  it('echoes an upstream X-Request-Id header', async () => {
    const res = await request(app)
      .get('/health')
      .set('X-Request-Id', 'test-req-123');
    expect(res.headers['x-request-id']).toBe('test-req-123');
    expect(res.headers['x-trace-id']).toBe('test-req-123');
  });
});

describe('Unknown route', () => {
  let app;

  beforeAll(() => {
    ({ app } = createApp());
  });

  it('returns 404 for missing route', async () => {
    const res = await request(app).get('/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.data).toBeNull();
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
