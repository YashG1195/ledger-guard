export async function signRequest(privateKeyPem, timestamp, bodyString) {
  if (!privateKeyPem?.trim()) {
    throw new Error('Set up a tenant signing key before creating a charge.');
  }

  const pem = privateKeyPem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  const keyBytes = Uint8Array.from(atob(pem), (character) => character.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBytes,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const message = new TextEncoder().encode(`${timestamp}.${bodyString}`);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, message);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}
