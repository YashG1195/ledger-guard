const textEncoder = new TextEncoder();

function decodePem(pem) {
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s/g, '');
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function importPrivateKey(pkcs8Pem) {
  return crypto.subtle.importKey(
    'pkcs8',
    decodePem(pkcs8Pem),
    {
      name: 'RSASSA-PKCS1-v1_5',
      hash: 'SHA-256',
    },
    false,
    ['sign']
  );
}

export async function signRequest(
  pkcs8PrivateKeyPem,
  body,
  timestamp = String(Math.floor(Date.now() / 1000))
) {
  if (typeof body !== 'string') {
    throw new TypeError('body must be the exact JSON string sent in the request');
  }
  if (typeof timestamp !== 'string' || !timestamp.trim() || timestamp !== timestamp.trim()) {
    throw new TypeError('timestamp must be a non-empty string without surrounding whitespace');
  }

  const privateKey = await importPrivateKey(pkcs8PrivateKeyPem);
  const message = textEncoder.encode(`${timestamp}.${body}`);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, message);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}
