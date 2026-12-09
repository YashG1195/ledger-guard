import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';

import { env } from './config/env.js';
import { requestIdMiddleware } from './utils/requestId.js';
import { NotFoundError } from './utils/errors.js';
import { errorHandler } from './gateway/errorHandler.js';
import { getHealthStatus } from './utils/healthCheck.js';

import ledgerRoutes from './ledger/ledger.routes.js';
import analyticsRoutes from './analytics/analytics.routes.js';
import authRoutes from './gateway/auth.routes.js';
import cryptoRoutes from './crypto/crypto.routes.js';
import { initSocketIO } from './realtime/socketHandler.js';

export function captureRawBody(req, _res, buf) {
  req.rawBody = Buffer.isBuffer(buf) ? Buffer.from(buf) : Buffer.alloc(0);
}

export function createApp() {
  const app = express();
  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: env.CORS_ORIGIN },
  });
  app.set('io', io);

  // security and parser middleware
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(
    express.json({
      limit: '100kb',
      verify: captureRawBody,
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // trace request id and attach child logger
  app.use(requestIdMiddleware);

  // basic request timing logger
  app.use((req, res, next) => {
    const started = performance.now();
    res.on('finish', () => {
      const durationMs = Number((performance.now() - started).toFixed(2));
      req.log.info(
        {
          step: 'http.response',
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          tenantId: req.tenant?.orgId || req.tenantId || null,
          durationMs,
          elapsedMs: durationMs,
        },
        'request completed'
      );
    });
    next();
  });

  // health probe checking Redis and MongoDB connectivity
  app.get('/health', async (_req, res) => {
    const health = await getHealthStatus(app.get('healthProbes') || {});
    if (health.healthy) {
      return res.status(200).json({
        success: true,
        data: {
          status: health.status,
          env: health.env,
          timestamp: health.timestamp,
          checks: health.checks,
        },
        error: null,
      });
    }

    return res.status(503).json({
      success: false,
      data: {
        status: health.status,
        env: health.env,
        timestamp: health.timestamp,
        checks: health.checks,
      },
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'One or more dependencies are unhealthy',
      },
    });
  });

  // domain routers
  app.use('/auth', authRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/crypto', cryptoRoutes);
  app.use('/api/v1/crypto', cryptoRoutes);
  app.use('/ledger', ledgerRoutes);
  app.use('/api/v1/ledger', ledgerRoutes);
  app.use('/analytics', analyticsRoutes);
  app.use('/api/v1/analytics', analyticsRoutes);

  // catch unmapped routes
  app.use((req, _res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  // centralized error handler
  app.use(errorHandler);

  initSocketIO(io);

  return { app, httpServer, io };
}
