const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { signRequest } = require('../clients/sign.node.js');

async function readResponse(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function main() {
  const token = process.env.LEDGER_GUARD_TOKEN;
  const privateKeyPath = process.env.LEDGER_GUARD_PRIVATE_KEY;
  if (!token || !privateKeyPath) {
    throw new Error('Set LEDGER_GUARD_TOKEN and LEDGER_GUARD_PRIVATE_KEY before running the demo.');
  }

  const baseUrl = (process.env.LEDGER_GUARD_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/api/v1/ledger/charge`;
  const privateKeyPem = await readFile(path.resolve(privateKeyPath), 'utf8');
  const originalBody = JSON.stringify({
    amount: 12.5,
    currency: 'USD',
    description: 'Signature tampering demo',
  });

  const valid = signRequest({ body: originalBody, privateKeyPem });
  const validResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `demo-valid-${randomUUID()}`,
      ...valid.headers,
    },
    body: valid.rawBody,
  });

  const tampered = signRequest({ body: originalBody, privateKeyPem });
  const tamperedBody = JSON.stringify({
    amount: 12.51,
    currency: 'USD',
    description: 'Signature tampering demo',
  });
  const tamperedResponse = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `demo-tampered-${randomUUID()}`,
      ...tampered.headers,
    },
    body: tamperedBody,
  });

  console.log('Valid request:');
  console.log(JSON.stringify({ status: validResponse.status, body: await readResponse(validResponse) }, null, 2));
  console.log('\nTampered request:');
  console.log(
    JSON.stringify({ status: tamperedResponse.status, body: await readResponse(tamperedResponse) }, null, 2)
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
