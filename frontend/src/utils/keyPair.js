function toPem(label, bytes) {
  const base64 = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const wrapped = base64.match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----`;
}

export async function createSigningKeyPair() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const [privateKey, publicKey] = await Promise.all([crypto.subtle.exportKey('pkcs8', pair.privateKey), crypto.subtle.exportKey('spki', pair.publicKey)]);
  return {
    privatePem: toPem('PRIVATE KEY', privateKey),
    publicPem: toPem('PUBLIC KEY', publicKey),
  };
}
