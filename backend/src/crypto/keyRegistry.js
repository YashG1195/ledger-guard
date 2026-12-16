import { createPublicKey } from 'crypto';
import { connectionManager } from '../db/connectionManager.js';
import { TenantSettingsSchema } from '../db/schemas/index.js';
import { ValidationError } from '../utils/errors.js';

const MIN_RSA_MODULUS_BITS = 2048;

export function validateRsaPublicKey(publicKeyPem) {
  if (typeof publicKeyPem !== 'string' || !publicKeyPem.trim()) {
    throw new ValidationError('Public key PEM must be a non-empty string');
  }

  const normalizedPem = publicKeyPem.trim();
  if (/BEGIN [A-Z ]*PRIVATE KEY/.test(normalizedPem) || !/BEGIN (?:RSA )?PUBLIC KEY/.test(normalizedPem)) {
    throw new ValidationError('Submitted key must be a PEM-encoded public key');
  }

  let keyObject;

  try {
    keyObject = createPublicKey({ key: normalizedPem, format: 'pem' });
  } catch (err) {
    throw new ValidationError(`Invalid RSA public key PEM: ${err.message}`);
  }

  if (keyObject.type !== 'public') {
    throw new ValidationError('Submitted key must be a public key');
  }

  if (keyObject.asymmetricKeyType !== 'rsa') {
    throw new ValidationError(
      `Unsupported key algorithm "${keyObject.asymmetricKeyType}"; RSA is required`
    );
  }

  const modulusLength = keyObject.asymmetricKeyDetails?.modulusLength || 0;
  if (modulusLength < MIN_RSA_MODULUS_BITS) {
    throw new ValidationError(
      `RSA public key must be at least ${MIN_RSA_MODULUS_BITS} bits (received ${modulusLength})`
    );
  }

  return normalizedPem;
}

async function resolveTenantSettingsModel(orgId, conn) {
  if (typeof orgId !== 'string' || !orgId.trim()) {
    throw new ValidationError('Valid orgId string is required');
  }

  // Always operate on an isolated tenant connection, never a shared default connection
  const tenantConn = conn || (await connectionManager.getTenantConnection(orgId.trim()));
  const TenantSettings =
    tenantConn.models?.TenantSettings ||
    tenantConn.model('TenantSettings', TenantSettingsSchema);

  return TenantSettings;
}

export async function registerTenantPublicKey(orgId, publicKeyPem, conn = null, userId = null) {
  const cleanOrgId = typeof orgId === 'string' ? orgId.trim() : '';
  const validatedPem = validateRsaPublicKey(publicKeyPem);
  const TenantSettings = await resolveTenantSettingsModel(cleanOrgId, conn);

  const now = new Date();
  if (userId != null) {
    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!cleanUserId) throw new ValidationError('Valid userId string is required');

    let updated = await TenantSettings.findOneAndUpdate(
      { orgId: cleanOrgId, 'publicKeys.userId': cleanUserId },
      { $set: { 'publicKeys.$.publicKeyPem': validatedPem, 'publicKeys.$.updatedAt': now } },
      { new: true },
    ).lean();

    if (!updated) {
      updated = await TenantSettings.findOneAndUpdate(
        { orgId: cleanOrgId },
        {
          $push: { publicKeys: { userId: cleanUserId, publicKeyPem: validatedPem, updatedAt: now } },
          $setOnInsert: { orgId: cleanOrgId, monthlyLimit: 0 },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
    }

    const registeredKey = updated.publicKeys.find((key) => key.userId === cleanUserId);
    return {
      orgId: updated.orgId,
      userId: cleanUserId,
      publicKeyPem: registeredKey?.publicKeyPem || validatedPem,
      publicKeyUpdatedAt: registeredKey?.updatedAt || now,
    };
  }

  const updated = await TenantSettings.findOneAndUpdate(
    { orgId: cleanOrgId },
    {
      $set: {
        publicKeyPem: validatedPem,
        publicKeyUpdatedAt: now,
      },
      $setOnInsert: {
        orgId: cleanOrgId,
        monthlyLimit: 0,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    }
  ).lean();

  return {
    orgId: updated.orgId,
    publicKeyPem: updated.publicKeyPem,
    publicKeyUpdatedAt: updated.publicKeyUpdatedAt,
  };
}

export async function getTenantPublicKey(orgId, conn = null, userId = null) {
  const cleanOrgId = typeof orgId === 'string' ? orgId.trim() : '';
  const TenantSettings = await resolveTenantSettingsModel(cleanOrgId, conn);

  const settings = await TenantSettings.findOne({ orgId: cleanOrgId }).lean();
  if (userId != null && Array.isArray(settings?.publicKeys) && settings.publicKeys.length) {
    return settings.publicKeys.find((key) => key.userId === userId)?.publicKeyPem || null;
  }
  return settings?.publicKeyPem || null;
}
