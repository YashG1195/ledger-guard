import { z } from 'zod';
import { ValidationError } from '../utils/errors.js';

export const usageQuerySchema = z.object({
  range: z.enum(['7d', '30d', '90d']).default('30d'),
  granularity: z.enum(['day', 'week', 'month']).default('day'),
  toDate: z.string().optional(),
});

export function validateUsageQuery(data) {
  const result = usageQuerySchema.safeParse(data);
  if (!result.success) {
    throw new ValidationError('Invalid query parameters', result.error.flatten().fieldErrors);
  }
  return result.data;
}
