import { generateKeyPairSync, sign, createPublicKey } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { jest } from '@jest/globals';
import { verifyPayload, constantTimeEqual } from '../src/crypto/signature.js';
import {
  validateRsaPublicKey,
  registerTenantPublicKey,
  getTenantPublicKey,
} from '../src/crypto/keyRegistry.js';
import { connectionManager } from '../src/db/connectionManager.js';
import { generateRsaKeyPair } from '../scripts/generateKeys.js';
import { createApp, captureRawBody } from '../src/app.js';

function createRsaPair(modulusLength = 2048) {
  return generateKeyPairSync('rsa', {
    modulusLength,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function signMessage(privateKeyPem, timestamp, rawBody) {
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8');
  const message = Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), bodyBuf]);
  return sign('RSA-SHA256', message, privateKeyPem).toString('base64');
}

describe('src/crypto/signature.js - verifyPayload', () => {
  const keyPairA = createRsaPair(2048);
  const keyPairB = createRsaPair(2048);
  const timestamp = '1733140000';
  const rawBody = '{"amount":2500,"currency":"USD"}';

  it('returns true for a valid RSA-SHA256 signature with string rawBody', () => {
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, rawBody);

    const valid = verifyPayload({
      publicKeyPem: keyPairA.publicKey,
      rawBody,
      timestamp,
      signatureB64,
    });

    expect(valid).toBe(true);
  });

  it('returns true for a valid RSA-SHA256 signature with Buffer rawBody', () => {
    const bodyBuf = Buffer.from('{\n  "amount" : 2500,\n  "currency" : "USD"\n}', 'utf8');
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, bodyBuf);

    const valid = verifyPayload({
      publicKeyPem: keyPairA.publicKey,
      rawBody: bodyBuf,
      timestamp,
      signatureB64,
    });

    expect(valid).toBe(true);
  });

  it('returns false when the body is modified', () => {
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, rawBody);

    const valid = verifyPayload({
      publicKeyPem: keyPairA.publicKey,
      rawBody: '{"amount":9999,"currency":"USD"}',
      timestamp,
      signatureB64,
    });

    expect(valid).toBe(false);
  });

  it('returns false when whitespace in rawBody changes (exact bytes check)', () => {
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, rawBody);

    const valid = verifyPayload({
      publicKeyPem: keyPairA.publicKey,
      rawBody: '{ "amount": 2500, "currency": "USD" }',
      timestamp,
      signatureB64,
    });

    expect(valid).toBe(false);
  });

  it('returns false when the timestamp is modified', () => {
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, rawBody);

    const valid = verifyPayload({
      publicKeyPem: keyPairA.publicKey,
      rawBody,
      timestamp: '1733140001',
      signatureB64,
    });

    expect(valid).toBe(false);
  });

  it('returns false when verified against the wrong public key', () => {
    const signatureB64 = signMessage(keyPairA.privateKey, timestamp, rawBody);

    const valid = verifyPayload({
      publicKeyPem: keyPairB.publicKey,
      rawBody,
      timestamp,
      signatureB64,
    });

    expect(valid).toBe(false);
  });

  it('returns false and never throws on malformed base64 or malformed inputs', () => {
    const malformedCases = [
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp, signatureB64: '!!!not-valid-base64!!!' },
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp, signatureB64: 'abc' },
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp, signatureB64: '' },
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp, signatureB64: null },
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp, signatureB64: 12345 },
      { publicKeyPem: 'not-a-pem', rawBody, timestamp, signatureB64: 'AAAA' },
      { publicKeyPem: keyPairA.privateKey, rawBody, timestamp, signatureB64: 'AAAA' },
      { publicKeyPem: keyPairA.publicKey, rawBody: null, timestamp, signatureB64: 'AAAA' },
      { publicKeyPem: keyPairA.publicKey, rawBody, timestamp: '', signatureB64: 'AAAA' },
      undefined,
      {},
    ];

    for (const input of malformedCases) {
      expect(() => verifyPayload(input)).not.toThrow();
      expect(verifyPayload(input)).toBe(false);
    }
  });

  it('compares buffers safely using constantTimeEqual', () => {
    expect(constantTimeEqual(Buffer.from('abc'), Buffer.from('abc'))).toBe(true);
    expect(constantTimeEqual(Buffer.from('abc'), Buffer.from('abd'))).toBe(false);
    expect(constantTimeEqual(Buffer.from('abc'), Buffer.from('abcd'))).toBe(false);
    expect(constantTimeEqual('abc', Buffer.from('abc'))).toBe(false);
  });
});

describe('src/crypto/keyRegistry.js', () => {
  const keyPair2048 = createRsaPair(2048);
  const keyPair1024 = createRsaPair(1024);
  const ecPair = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  it('validates 2048-bit RSA public keys and rejects weak or non-RSA keys', () => {
    expect(validateRsaPublicKey(keyPair2048.publicKey)).toBe(keyPair2048.publicKey.trim());

    expect(() => validateRsaPublicKey(keyPair1024.publicKey)).toThrow(/at least 2048 bits/);
    expect(() => validateRsaPublicKey(ecPair.publicKey)).toThrow(/RSA is required/);
    expect(() => validateRsaPublicKey(keyPair2048.privateKey)).toThrow(/PEM-encoded public key/);
    expect(() => validateRsaPublicKey('invalid pem')).toThrow(/PEM-encoded public key/);
    expect(() =>
      validateRsaPublicKey('-----BEGIN PUBLIC KEY-----\nnot-valid\n-----END PUBLIC KEY-----')
    ).toThrow(/Invalid RSA public key/);
    expect(() => validateRsaPublicKey('')).toThrow();
  });

  it('stores and fetches tenant public keys exclusively through connectionManager per orgId', async () => {
    const stores = new Map();
    const originalGetConn = connectionManager.getTenantConnection.bind(connectionManager);

    connectionManager.getTenantConnection = jest.fn(async (orgId) => {
      if (!stores.has(orgId)) stores.set(orgId, new Map());
      const tenantStore = stores.get(orgId);

      return {
        models: {
          TenantSettings: {
            findOneAndUpdate: jest.fn((filter, update) => ({
              lean: async () => {
                const existing = tenantStore.get(filter.orgId) || {
                  orgId: filter.orgId,
                  monthlyLimit: 0,
                };
                const nextDoc = { ...existing, ...update.$set };
                tenantStore.set(filter.orgId, nextDoc);
                return nextDoc;
              },
            })),
            findOne: jest.fn((filter) => ({
              lean: async () => tenantStore.get(filter.orgId) || null,
            })),
          },
        },
      };
    });

    try {
      const otherPair = createRsaPair(2048);

      await registerTenantPublicKey('org_alpha', keyPair2048.publicKey);
      await registerTenantPublicKey('org_beta', otherPair.publicKey);

      expect(connectionManager.getTenantConnection).toHaveBeenCalledWith('org_alpha');
      expect(connectionManager.getTenantConnection).toHaveBeenCalledWith('org_beta');

      const fetchedAlpha = await getTenantPublicKey('org_alpha');
      const fetchedBeta = await getTenantPublicKey('org_beta');
      const fetchedMissing = await getTenantPublicKey('org_gamma');

      expect(fetchedAlpha).toBe(keyPair2048.publicKey.trim());
      expect(fetchedBeta).toBe(otherPair.publicKey.trim());
      expect(fetchedAlpha).not.toBe(fetchedBeta);
      expect(fetchedMissing).toBeNull();
    } finally {
      connectionManager.getTenantConnection = originalGetConn;
    }
  });
});

describe('scripts/generateKeys.js', () => {
  it('generates a 2048-bit RSA keypair usable for signing and verification', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerguard-keys-'));
    try {
      const { privateKeyPath, publicKeyPath, publicKey, privateKey } = generateRsaKeyPair(tmpDir);

      expect(fs.existsSync(privateKeyPath)).toBe(true);
      expect(fs.existsSync(publicKeyPath)).toBe(true);

      const pubObj = createPublicKey(publicKey);
      expect(pubObj.asymmetricKeyType).toBe('rsa');
      expect(pubObj.asymmetricKeyDetails.modulusLength).toBe(2048);

      const ts = '1733140500';
      const body = '{"event":"ping"}';
      const sig = signMessage(privateKey, ts, body);

      expect(
        verifyPayload({
          publicKeyPem: publicKey,
          rawBody: body,
          timestamp: ts,
          signatureB64: sig,
        })
      ).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('express.json req.rawBody capture', () => {
  it('captures exact raw request body bytes via app.js captureRawBody verify hook', async () => {
    const { app } = createApp();
    const rawApp = express();
    rawApp.use(
      express.json({
        limit: '100kb',
        verify: captureRawBody,
      })
    );

    const keyPair = createRsaPair(2048);
    const ts = '1733140999';
    const nonCompactJson = '{\n  "accountId" : "acc_1",\n  "amount" : 4200\n}';
    const sig = signMessage(keyPair.privateKey, ts, nonCompactJson);

    rawApp.post('/echo-verify', (req, res) => {
      const verified = verifyPayload({
        publicKeyPem: keyPair.publicKey,
        rawBody: req.rawBody,
        timestamp: ts,
        signatureB64: sig,
      });
      res.json({
        rawBodyUtf8: req.rawBody.toString('utf8'),
        verified,
      });
    });

    const res = await request(rawApp)
      .post('/echo-verify')
      .set('Content-Type', 'application/json')
      .send(nonCompactJson);

    expect(res.status).toBe(200);
    expect(res.body.rawBodyUtf8).toBe(nonCompactJson);
    expect(res.body.verified).toBe(true);

    // Also confirm createApp() wires express.json verify cleanly without breaking normal JSON endpoints
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
  });
});
