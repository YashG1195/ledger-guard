import { Router } from 'express';
import { authGateway } from '../gateway/auth.middleware.js';
import { resolveTenant, tenantContext } from '../gateway/tenant.middleware.js';
import { tenantRateLimiter } from '../gateway/rateLimiter.js';
import * as ctrl from './crypto.controller.js';

const router = Router();

router.use(authGateway, resolveTenant, tenantRateLimiter, tenantContext);

router.post('/public-key', ctrl.registerPublicKey);

export default router;
