import { Router } from 'express';
import { authGateway } from '../gateway/auth.middleware.js';
import { resolveTenant, tenantContext } from '../gateway/tenant.middleware.js';
import * as ctrl from './analytics.controller.js';

const router = Router();

// Analytics endpoints require authentication and isolated tenant database context
router.use(authGateway, resolveTenant, tenantContext);

router.get('/usage', ctrl.getUsage);
router.post('/usage', ctrl.recordUsage);
router.get('/by-resource', ctrl.getByResource);
router.get('/limits', ctrl.getLimits);
router.get('/summary', ctrl.getSummary);
router.get('/trends', ctrl.getTrends);

export default router;
