import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import * as analyticsService from './analytics.service.js';
import {
  validateUsageQuery,
  validateByResourceQuery,
  validateLimitsQuery,
} from './analytics.schemas.js';

export const getUsage = asyncHandler(async (req, res) => {
  const query = validateUsageQuery(req.query);
  const tenantId = req.tenant?.orgId || req.tenantId;
  const result = await analyticsService.getUsage(tenantId, query, req.log, req.db);
  sendSuccess(res, result);
});

export const getByResource = asyncHandler(async (req, res) => {
  const query = validateByResourceQuery(req.query);
  // Strict tenant isolation: orgId derived solely from verified token
  const tenantId = req.tenant.orgId;
  const result = await analyticsService.getByResource(tenantId, query, req.log, req.db);
  sendSuccess(res, result);
});

export const getLimits = asyncHandler(async (req, res) => {
  const query = validateLimitsQuery(req.query);
  // Strict tenant isolation: orgId derived solely from verified token
  const tenantId = req.tenant.orgId;
  const result = await analyticsService.getLimits(tenantId, query, req.log, req.db);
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
