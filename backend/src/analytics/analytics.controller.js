import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as analyticsService from './analytics.service.js';
import { validateUsageQuery } from './analytics.schemas.js';

export const getUsage = asyncHandler(async (req, res) => {
  const query = validateUsageQuery(req.query);
  const tenantId = req.tenant?.orgId || req.tenantId;
  const result = await analyticsService.getUsage(tenantId, query, req.log, req.db);
  sendSuccess(res, result);
});

export const getSummary = asyncHandler(async (req, res) => {
  const result = await analyticsService.getSummary(req.tenantId, req.query, req.log, req.db);
  sendSuccess(res, result);
});

export const getTrends = asyncHandler(async (req, res) => {
  const result = await analyticsService.getTrends(req.tenantId, req.query, req.log, req.db);
  sendSuccess(res, result);
});
