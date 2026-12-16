import { api } from './api.js';
import { signRequest } from '../utils/crypto.js';
import { useAuthStore } from '../store/authStore.js';

const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 15_000;

function getErrorCode(error) {
  return error.response?.data?.error?.code || error.code;
}

function isRetryable(error) {
  if (error.definitiveFailure) return false;
  if (error.response?.status === 409 && getErrorCode(error) === 'LOCK_CONFLICT') return true;
  return !error.response;
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export async function createCharge(payload, privateKeyPem, { simulateFailure = false } = {}) {
  const bodyString = JSON.stringify(payload);
  const idempotencyKey = crypto.randomUUID();
  const token = useAuthStore.getState().token;
  if (!token) throw new Error('Sign in again before creating a charge.');

  let previousTimestamp = 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const timestamp = String(Math.max(Math.floor(Date.now() / 1000), previousTimestamp + 1));
    previousTimestamp = Number(timestamp);
    const signature = await signRequest(privateKeyPem, timestamp, bodyString);

    try {
      const response = await api.post('/ledger/charge', bodyString, {
        timeout: REQUEST_TIMEOUT_MS,
        transformRequest: [(data) => data],
        headers: {
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idempotencyKey,
          'X-Timestamp': timestamp,
          'X-Signature': signature,
          'Content-Type': 'application/json',
          ...(import.meta.env.DEV && simulateFailure ? { 'X-Simulate-Failure': 'timeout' } : {}),
        },
      });
      const result = response.data.data;
      if (result?.status === 'failed') {
        const failure = new Error(result.metadata?.failureReason || 'The charge failed.');
        failure.code = result.metadata?.errorCode || 'CHARGE_FAILED';
        failure.definitiveFailure = true;
        throw failure;
      }

      return {
        data: result,
        replayed: response.headers['idempotency-replayed'] === 'true',
      };
    } catch (error) {
      if (!isRetryable(error) || attempt === MAX_ATTEMPTS) throw error;
      await wait(250 * attempt);
    }
  }
}
