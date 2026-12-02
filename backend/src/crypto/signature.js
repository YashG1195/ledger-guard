import { createPublicKey, createSign, createVerify, timingSafeEqual, verify } from 'crypto';
import { getPrivateKey, getPublicKey } from './keys.js';
import { ServiceUnavailableError } from '../utils/errors.js';

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function constantTimeEqual(bufA, bufB) {
  try {
    if (!Buffer.isBuffer(bufA) || !Buffer.isBuffer(bufB)) {
      return false;
    }
    if (bufA.length !== bufB.length) {
      return false;
    }
    return timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function decodeStrictBase64(signatureB64) {
  if (typeof signatureB64 !== 'string') return null;

  const trimmed = signatureB64.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !BASE64_PATTERN.test(trimmed)) {
    return null;
  }

  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.length === 0) {
    return null;
  }

  // Constant-time canonical round-trip check catches non-canonical trailing bits
  const canonical = Buffer.from(decoded.toString('base64'), 'utf8');
  const provided = Buffer.from(trimmed, 'utf8');
  if (!constantTimeEqual(canonical, provided)) {
    return null;
  }

  return decoded;
}

export function verifyPayload({ publicKeyPem, rawBody, timestamp, signatureB64 } = {}) {
  try {
    if (typeof publicKeyPem !== 'string' || !publicKeyPem.trim()) {
      return false;
    }

    const tsStr =
      typeof timestamp === 'string'
        ? timestamp.trim()
        : typeof timestamp === 'number' && Number.isFinite(timestamp)
          ? String(timestamp)
          : '';
    if (!tsStr) {
      return false;
    }

    if (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') {
      return false;
    }

    const signatureBuf = decodeStrictBase64(signatureB64);
    if (!signatureBuf) {
      return false;
    }

    const trimmedPem = publicKeyPem.trim();
    if (/BEGIN [A-Z ]*PRIVATE KEY/.test(trimmedPem) || !/BEGIN (?:RSA )?PUBLIC KEY/.test(trimmedPem)) {
      return false;
    }

    const keyObject = createPublicKey({ key: trimmedPem, format: 'pem' });
    if (keyObject.type !== 'public' || keyObject.asymmetricKeyType !== 'rsa') {
      return false;
    }

    const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
    const messageBuf = Buffer.concat([Buffer.from(`${tsStr}.`, 'utf8'), bodyBuf]);

    return verify('RSA-SHA256', messageBuf, keyObject, signatureBuf);
  } catch {
    return false;
  }
}

export function signPayload(payload) {
  const privateKey = getPrivateKey();
  if (!privateKey) {
    throw new ServiceUnavailableError('Private key not loaded');
  }

  const sign = createSign('SHA256');
  sign.update(typeof payload === 'string' ? payload : JSON.stringify(payload));
  return sign.sign(privateKey, 'base64');
}

export function verifySignature(payload, signature) {
  const publicKey = getPublicKey();
  if (!publicKey) {
    throw new ServiceUnavailableError('Public key not loaded');
  }

  const verifyObj = createVerify('SHA256');
  verifyObj.update(typeof payload === 'string' ? payload : JSON.stringify(payload));
  return verifyObj.verify(publicKey, signature, 'base64');
}
