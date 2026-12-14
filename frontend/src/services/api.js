import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  let token;
  try {
    token = JSON.parse(sessionStorage.getItem('ledgerguard-auth') || 'null')?.state?.token;
  } catch {
    token = null;
  }
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export function errorMessage(error) {
  return error.response?.data?.error?.message || error.message || 'Something went wrong';
}

export const authApi = {
  async login(credentials) { return (await api.post('/auth/login', credentials)).data.data; },
  async mockUsers() { return (await api.get('/auth/mock-users')).data.data.users; },
};
export const ledgerApi = {
  async transactions(params = {}) { return (await api.get('/ledger/transactions', { params })).data.data; },
  async charge(body, signingKey) {
    const rawBody = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await signRequest(signingKey, timestamp, rawBody);
    return (await api.post('/ledger/charge', rawBody, { headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID(),
      'X-Timestamp': timestamp, 'X-Signature': signature,
    } })).data.data;
  },
};
export const analyticsApi = {
  async usage(params = {}) { return (await api.get('/analytics/usage', { params })).data.data; },
  async summary() { return (await api.get('/analytics/summary')).data.data; },
  async byResource(params = {}) { return (await api.get('/analytics/by-resource', { params })).data.data; },
};
export const cryptoApi = {
  async registerPublicKey(publicKeyPem) { return (await api.post('/crypto/public-key', { publicKeyPem })).data.data; },
};

async function signRequest(privateKeyPem, timestamp, rawBody) {
  if (!privateKeyPem?.trim()) throw new Error('Add your tenant RSA private key in Settings before charging.');
  const pem = privateKeyPem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const bytes = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const message = new TextEncoder().encode(`${timestamp}.${rawBody}`);
  const signed = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, message);
  return btoa(String.fromCharCode(...new Uint8Array(signed)));
}
