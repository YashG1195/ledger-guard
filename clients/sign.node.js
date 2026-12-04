const { createSign } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

function signRequest({ body, privateKeyPem, timestamp = Math.floor(Date.now() / 1000) }) {
  if (typeof privateKeyPem !== 'string' || !privateKeyPem.trim()) {
    throw new TypeError('privateKeyPem must be a non-empty PEM string');
  }

  const rawBody = typeof body === 'string' ? body : JSON.stringify(body);
  if (typeof rawBody !== 'string') {
    throw new TypeError('body must be a string or JSON-serializable value');
  }

  if (
    (typeof timestamp !== 'string' && typeof timestamp !== 'number') ||
    (typeof timestamp === 'number' && !Number.isFinite(timestamp))
  ) {
    throw new TypeError('timestamp must be a non-empty string or finite number');
  }

  const timestampHeader = String(timestamp);
  if (!timestampHeader.trim() || timestampHeader !== timestampHeader.trim()) {
    throw new TypeError('timestamp must be a non-empty string or number');
  }

  const signer = createSign('RSA-SHA256');
  signer.update(`${timestampHeader}.${rawBody}`, 'utf8');

  const signature = signer.sign(privateKeyPem, 'base64');
  return {
    rawBody,
    timestamp: timestampHeader,
    signature,
    headers: {
      'X-Timestamp': timestampHeader,
      'X-Signature': signature,
    },
  };
}

exports.signRequest = signRequest;

function shellQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

async function main() {
  const [keyPathArg, bodyArg] = process.argv.slice(2);
  const privateKeyPath = keyPathArg || process.env.LEDGER_GUARD_PRIVATE_KEY;
  if (!privateKeyPath) {
    throw new Error(
      'Usage: node clients/sign.node.js <private-key.pem> [json-body]\n' +
        'Or set LEDGER_GUARD_PRIVATE_KEY.'
    );
  }

  const privateKeyPem = await readFile(path.resolve(privateKeyPath), 'utf8');
  const rawBody =
    bodyArg ?? JSON.stringify({ amount: 19.95, currency: 'USD', description: 'Demo charge' });
  const signed = signRequest({ body: rawBody, privateKeyPem });
  const baseUrl = (process.env.LEDGER_GUARD_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/api/v1/ledger/charge`;

  console.log(`X-Timestamp: ${signed.timestamp}`);
  console.log(`X-Signature: ${signed.signature}`);
  console.log('\nCurl example:');
  console.log(
    [
      `curl -X POST ${shellQuote(endpoint)} \\`,
      `  -H ${shellQuote('Authorization: Bearer YOUR_JWT')} \\`,
      `  -H ${shellQuote('Idempotency-Key: demo-charge-001')} \\`,
      `  -H ${shellQuote(`X-Timestamp: ${signed.timestamp}`)} \\`,
      `  -H ${shellQuote(`X-Signature: ${signed.signature}`)} \\`,
      `  -H ${shellQuote('Content-Type: application/json')} \\`,
      `  --data ${shellQuote(signed.rawBody)}`,
    ].join('\n')
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
