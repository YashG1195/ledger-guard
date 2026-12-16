import { z } from 'zod';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/response.js';
import { ValidationError } from '../utils/errors.js';
import { registerTenantPublicKey } from './keyRegistry.js';

const registerPublicKeySchema = z.object({
  publicKeyPem: z
    .string({ required_error: 'publicKeyPem is required' })
    .min(1, 'publicKeyPem cannot be empty'),
});

export const registerPublicKey = asyncHandler(async (req, res) => {
  const parsed = registerPublicKeySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ValidationError('Invalid public key payload', parsed.error.flatten().fieldErrors);
  }

  const orgId = req.tenant.orgId;
  const userId = req.tenant.userId;
  const result = await registerTenantPublicKey(orgId, parsed.data.publicKeyPem, req.db || null, userId);

  sendSuccess(res, result, 201);
});
