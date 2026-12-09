import { Router } from 'express';
import { authGateway } from '../gateway/auth.middleware.js';
import { resolveTenant, tenantContext } from '../gateway/tenant.middleware.js';
import { tenantRateLimiter } from '../gateway/rateLimiter.js';
import { verifySignatureMiddleware } from '../crypto/verifySignature.middleware.js';
import * as ctrl from './ledger.controller.js';
import { charge } from './charge.controller.js';

const router = Router();
const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE']);

// All ledger routes require authentication + tenant rate limiting + tenant context
router.use(authGateway, resolveTenant, tenantRateLimiter, tenantContext);

// State-changing ledger routes require RSA-SHA256 payload signature + replay protection
router.use((req, res, next) => {
  if (MUTATING_METHODS.has(req.method)) {
    return verifySignatureMiddleware(req, res, next);
  }
  return next();
});

router.post('/charge', charge);

router.post('/transactions', ctrl.createTransaction);
router.get('/transactions', ctrl.listTransactions);
router.get('/transactions/:id', ctrl.getTransaction);

export default router;
