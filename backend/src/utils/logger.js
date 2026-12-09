import pino from 'pino';
import { env } from '../config/env.js';
import { getTraceContext } from './traceContext.js';

export const REDACT_PATHS = [
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'signature',
  'signatureB64',
  'privateKey',
  'privateKeyPem',
  'secret',
  'password',
  'email',
  'amount',
  'req.headers.authorization',
  'req.headers["x-signature"]',
  'req.headers["x-api-key"]',
  'headers.authorization',
  'headers["x-signature"]',
  'body.token',
  'body.password',
  'body.privateKey',
  'body.privateKeyPem',
  'body.signature',
  'body.email',
  'body.amount',
  '*.token',
  '*.authorization',
  '*.signature',
  '*.signatureB64',
  '*.privateKey',
  '*.privateKeyPem',
  '*.password',
  '*.email',
  '*.amount',
];

export function createLogger(destination, levelOverride) {
  const options = {
    level: levelOverride || env.LOG_LEVEL,
    base: { service: 'ledger-guard' },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    mixin() {
      const ctx = getTraceContext();
      if (!ctx) return {};
      return {
        traceId: ctx.traceId,
        ...(ctx.tenantId ? { tenantId: ctx.tenantId } : {}),
      };
    },
  };

  if (!destination && env.NODE_ENV !== 'production' && env.NODE_ENV !== 'test') {
    options.transport = {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname',
      },
    };
  }

  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();

export const childLogger = (requestId, traceId = requestId) =>
  logger.child({ requestId, traceId });
