import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');

export function generateRsaKeyPair(outputDir = path.join(backendDir, 'keys')) {
  fs.mkdirSync(outputDir, { recursive: true });

  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: {
      type: 'spki',
      format: 'pem',
    },
    privateKeyEncoding: {
      type: 'pkcs8',
      format: 'pem',
    },
  });

  const privateKeyPath = path.join(outputDir, 'private.pem');
  const publicKeyPath = path.join(outputDir, 'public.pem');

  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
  // Ensure restrictive permissions even if the private key file already existed
  fs.chmodSync(privateKeyPath, 0o600);

  fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644 });

  return { privateKeyPath, publicKeyPath, publicKey, privateKey };
}

function parseOutDir(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dir' && i + 1 < args.length) {
      return path.resolve(args[i + 1]);
    }
    if (args[i].startsWith('--dir=')) {
      return path.resolve(args[i].slice('--dir='.length));
    }
  }
  return path.join(backendDir, 'keys');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const outDir = parseOutDir(process.argv.slice(2));
  const { privateKeyPath, publicKeyPath } = generateRsaKeyPair(outDir);
  console.log(`[keys] Generated 2048-bit RSA key pair:`);
  console.log(`  Private key (mode 600): ${privateKeyPath}`);
  console.log(`  Public key:             ${publicKeyPath}`);
}
