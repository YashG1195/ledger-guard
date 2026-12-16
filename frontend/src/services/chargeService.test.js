import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  signRequest: vi.fn(),
  getState: vi.fn(),
  randomUUID: vi.fn(),
}));

vi.mock('./api.js', () => ({ api: { post: mocks.post } }));
vi.mock('../utils/crypto.js', () => ({ signRequest: mocks.signRequest }));
vi.mock('../store/authStore.js', () => ({ useAuthStore: { getState: mocks.getState } }));

import { createCharge } from './chargeService.js';

const payload = {
  amount: 1995,
  currency: 'USD',
  metadata: { description: 'Demo charge' },
};

describe('createCharge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getState.mockReturnValue({ token: 'jwt-token' });
    mocks.signRequest.mockImplementation(async (_key, timestamp, body) => `signature-${timestamp}-${body.length}`);
    vi.stubGlobal('crypto', { randomUUID: mocks.randomUUID });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sends a successful charge with the exact JSON body and dev simulation header', async () => {
    mocks.randomUUID.mockReturnValue('charge-key-success');
    mocks.post.mockResolvedValue({
      data: { data: { transactionId: 'transaction-1', status: 'completed' } },
      headers: { 'idempotency-replayed': 'false' },
    });

    const result = await createCharge(payload, 'private-key', { simulateFailure: true });
    const [path, bodyString, config] = mocks.post.mock.calls[0];

    expect(path).toBe('/ledger/charge');
    expect(bodyString).toBe(JSON.stringify(payload));
    expect(config.transformRequest[0](bodyString)).toBe(bodyString);
    expect(config.headers).toMatchObject({
      Authorization: 'Bearer jwt-token',
      'Idempotency-Key': 'charge-key-success',
      'Content-Type': 'application/json',
      'X-Simulate-Failure': 'timeout',
    });
    expect(result).toEqual({ data: { transactionId: 'transaction-1', status: 'completed' }, replayed: false });
  });

  it('uses a new idempotency key after a definitive simulated failure', async () => {
    mocks.randomUUID.mockReturnValueOnce('failed-charge-key').mockReturnValueOnce('next-charge-key');
    mocks.post
      .mockRejectedValueOnce({ response: { status: 500, data: { error: { code: 'NETWORK_TIMEOUT' } } } })
      .mockResolvedValueOnce({ data: { data: { transactionId: 'transaction-2', status: 'completed' } }, headers: {} });

    await expect(createCharge(payload, 'private-key', { simulateFailure: true })).rejects.toMatchObject({
      response: { status: 500 },
    });
    await createCharge(payload, 'private-key');

    expect(mocks.post).toHaveBeenCalledTimes(2);
    expect(mocks.post.mock.calls[0][2].headers['Idempotency-Key']).toBe('failed-charge-key');
    expect(mocks.post.mock.calls[1][2].headers['Idempotency-Key']).toBe('next-charge-key');
    expect(mocks.post.mock.calls[0][2].headers['X-Simulate-Failure']).toBe('timeout');
    expect(mocks.post.mock.calls[1][2].headers['X-Simulate-Failure']).toBeUndefined();
  });

  it('retries a network timeout with the same key and a fresh timestamp and signature', async () => {
    mocks.randomUUID.mockReturnValue('charge-key-retry');
    mocks.post
      .mockRejectedValueOnce({ code: 'ECONNABORTED' })
      .mockResolvedValueOnce({ data: { data: { transactionId: 'transaction-3', status: 'completed' } }, headers: {} });

    await createCharge(payload, 'private-key');

    const firstCall = mocks.post.mock.calls[0];
    const secondCall = mocks.post.mock.calls[1];
    expect(firstCall[1]).toBe(secondCall[1]);
    expect(firstCall[2].headers['Idempotency-Key']).toBe('charge-key-retry');
    expect(secondCall[2].headers['Idempotency-Key']).toBe('charge-key-retry');
    expect(secondCall[2].headers['X-Timestamp']).not.toBe(firstCall[2].headers['X-Timestamp']);
    expect(secondCall[2].headers['X-Signature']).not.toBe(firstCall[2].headers['X-Signature']);
    expect(mocks.signRequest).toHaveBeenCalledTimes(2);
    expect(mocks.signRequest.mock.calls[0][2]).toBe(mocks.signRequest.mock.calls[1][2]);
  });
});
