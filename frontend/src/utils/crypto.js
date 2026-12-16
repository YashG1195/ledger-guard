const DATABASE_NAME = 'ledgerguard-crypto';
const DATABASE_VERSION = 1;
const KEY_STORE_NAME = 'signingKeys';
const textEncoder = new TextEncoder();
const keyCache = new Map();
let databasePromise;
let activeIdentity;
let signingMemoryVersion = 0;

if (typeof window !== 'undefined') {
  window.sessionStorage?.removeItem('ledgerguard-private-key');
}

function normalizeIdentity(orgId, userId) {
  const organization = typeof orgId === 'string' ? orgId.trim() : '';
  const user = typeof userId === 'string' ? userId.trim() : '';
  if (!organization || !user) throw new Error('Organization and user identity are required for request signing.');
  return { orgId: organization, userId: user };
}

function identityCacheKey({ orgId, userId }) {
  return JSON.stringify([orgId, userId]);
}

function openDatabase() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(KEY_STORE_NAME)) {
        database.createObjectStore(KEY_STORE_NAME, { keyPath: ['orgId', 'userId'] });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open the signing key database.'));
    request.onblocked = () => reject(new Error('The signing key database is blocked by another tab.'));
  }).catch((error) => {
    databasePromise = undefined;
    throw error;
  });
  return databasePromise;
}

async function readRecord(identity) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(KEY_STORE_NAME, 'readonly');
    const request = transaction.objectStore(KEY_STORE_NAME).get([identity.orgId, identity.userId]);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Could not read the signing key.'));
  });
}

async function writeRecord(record) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(KEY_STORE_NAME, 'readwrite');
    transaction.objectStore(KEY_STORE_NAME).put(record);
    transaction.oncomplete = () => resolve(record);
    transaction.onerror = () => reject(transaction.error || new Error('Could not save the signing key.'));
    transaction.onabort = () => reject(transaction.error || new Error('Saving the signing key was aborted.'));
  });
}

function toPem(label, bytes) {
  const byteArray = new Uint8Array(bytes);
  let binary = '';
  for (const byte of byteArray) binary += String.fromCharCode(byte);
  const base64 = btoa(binary).match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${base64}\n-----END ${label}-----`;
}

export function setActiveSigningIdentity(orgId, userId) {
  const nextIdentity = normalizeIdentity(orgId, userId);
  if (!activeIdentity || identityCacheKey(activeIdentity) !== identityCacheKey(nextIdentity)) {
    signingMemoryVersion += 1;
  }
  activeIdentity = nextIdentity;
}

export function clearSigningKeyMemory() {
  signingMemoryVersion += 1;
  activeIdentity = undefined;
  keyCache.clear();
}

export async function getOrCreateSigningKeyPair(orgId, userId) {
  const identity = normalizeIdentity(orgId, userId);
  const cacheKey = identityCacheKey(identity);
  const existing = await readRecord(identity);
  if (existing?.keyPair?.privateKey && existing?.publicKeyPem) {
    keyCache.set(cacheKey, existing.keyPair);
    return existing;
  }

  const keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const publicKeySpki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
  const record = {
    ...identity,
    keyPair,
    publicKeyPem: toPem('PUBLIC KEY', publicKeySpki),
    registeredAt: null,
  };
  await writeRecord(record);
  keyCache.set(cacheKey, keyPair);
  return record;
}

export async function getSigningKeyStatus(orgId, userId) {
  const identity = normalizeIdentity(orgId, userId);
  const record = await readRecord(identity);
  return {
    hasKey: Boolean(record?.keyPair?.privateKey),
    registered: Boolean(record?.registeredAt),
    registeredAt: record?.registeredAt || null,
  };
}

export async function markSigningKeyRegistered(orgId, userId) {
  const identity = normalizeIdentity(orgId, userId);
  const record = await readRecord(identity);
  if (!record?.keyPair?.privateKey) throw new Error('No signing key exists for this organization and user.');
  await writeRecord({ ...record, registeredAt: new Date().toISOString() });
}

export async function markSigningKeyUnregistered(orgId, userId) {
  const identity = normalizeIdentity(orgId, userId);
  const record = await readRecord(identity);
  if (record) await writeRecord({ ...record, registeredAt: null });
}

export async function signRequest(body, timestamp) {
  if (typeof body !== 'string') throw new TypeError('body must be the exact JSON string sent in the request');
  if (typeof timestamp !== 'string' || !timestamp.trim() || timestamp !== timestamp.trim()) {
    throw new TypeError('timestamp must be a non-empty string without surrounding whitespace');
  }
  if (!activeIdentity) throw new Error('Sign in again to identify the organization signing key.');

  const identity = activeIdentity;
  const version = signingMemoryVersion;
  const cacheKey = identityCacheKey(identity);
  let keyPair = keyCache.get(cacheKey);
  if (!keyPair) {
    const record = await readRecord(identity);
    if (version !== signingMemoryVersion || identityCacheKey(activeIdentity) !== cacheKey) {
      throw new Error('The active signing identity changed. Retry the request.');
    }
    keyPair = record?.keyPair;
    if (!keyPair?.privateKey) throw new Error('Set up a signing key for this organization before creating a charge.');
    keyCache.set(cacheKey, keyPair);
  }

  const message = textEncoder.encode(`${timestamp}.${body}`);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, message);
  let binary = '';
  for (const byte of new Uint8Array(signature)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
