import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as analyticsService from './analytics.service.js';
import { withAnalyticsCache } from './analytics.cache.js';
import {
  validateUsageQuery,
  validateByResourceQuery,
  validateLimitsQuery,
  validateRecordUsage,
} from './analytics.schemas.js';

export const getUsage = withAnalyticsCache('usage', async (req) => {
  const query = validateUsageQuery(req.query);
  const tenantId = req.tenant?.orgId || req.tenantId;
  return analyticsService.getUsage(tenantId, query, req.log, req.db);
});

export const getByResource = withAnalyticsCache('by-resource', async (req) => {
  const query = validateByResourceQuery(req.query);
  const tenantId = req.tenant.orgId;
  return analyticsService.getByResource(tenantId, query, req.log, req.db);
});

export const getLimits = withAnalyticsCache('limits', async (req) => {
  const query = validateLimitsQuery(req.query);
  const tenantId = req.tenant.orgId;
  return analyticsService.getLimits(tenantId, query, req.log, req.db);
});

export const getSummary = withAnalyticsCache('summary', async (req) => {
  const tenantId = req.tenant?.orgId || req.tenantId;
  return analyticsService.getSummary(tenantId, req.query, req.log, req.db);
});

export const getTrends = withAnalyticsCache('trends', async (req) => {
  const tenantId = req.tenant?.orgId || req.tenantId;
  return analyticsService.getTrends(tenantId, req.query, req.log, req.db);
});

export const recordUsage = asyncHandler(async (req, res) => {
  const payload = validateRecordUsage(req.body);
  const tenantId = req.tenant.orgId;
  const result = await analyticsService.recordUsage(tenantId, payload, req.log, req.db);
  sendSuccess(res, result, 201);
});
