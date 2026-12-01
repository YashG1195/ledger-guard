import { z } from 'zod';
import { ValidationError } from '../utils/errors.js';

export const usageQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d']).default('30d'),
  granularity: z.enum(['day', 'week', 'month']).default('day'),
  toDate: z.string().optional(),
});

export const byResourceQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d', 'all']).default('30d'),
  toDate: z.string().optional(),
});

export const limitsQuerySchema = z.object({
  toDate: z.string().optional(),
});

export const recordUsageSchema = z.object({
  resource: z
    .string({ required_error: 'resource is required' })
    .trim()
    .min(1, 'resource cannot be empty'),
  cost: z
    .number({ required_error: 'cost is required' })
    .int('cost must be an integer in cents')
    .min(0, 'cost cannot be negative'),
  timestamp: z.union([z.string().datetime(), z.date()]).optional(),
});

export function validateUsageQuery(data) {
  const result = usageQuerySchema.safeParse(data);
  if (!result.success) {
    throw new ValidationError('Invalid query parameters', result.error.flatten().fieldErrors);
  }
  return result.data;
}

export function validateByResourceQuery(data) {
  const result = byResourceQuerySchema.safeParse(data);
  if (!result.success) {
    throw new ValidationError('Invalid query parameters', result.error.flatten().fieldErrors);
  }
  return result.data;
}

export function validateLimitsQuery(data) {
  const result = limitsQuerySchema.safeParse(data);
  if (!result.success) {
    throw new ValidationError('Invalid query parameters', result.error.flatten().fieldErrors);
  }
  return result.data;
}

export function validateRecordUsage(data) {
  const result = recordUsageSchema.safeParse(data);
  if (!result.success) {
    throw new ValidationError('Invalid usage payload', result.error.flatten().fieldErrors);
  }
  return result.data;
}
