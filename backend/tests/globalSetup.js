import fs from 'fs';
import os from 'os';
import path from 'path';

export default async function globalSetup() {
  process.env.PORT = '3001';
  process.env.NODE_ENV = 'test';
  process.env.MONGO_BASE_URI = 'mongodb://localhost:27017';
  process.env.REDIS_URL = 'redis://localhost:6379';
  process.env.JWT_PRIVATE_KEY_PATH = 'keys/private.pem';
  process.env.JWT_PUBLIC_KEY_PATH = 'keys/public.pem';
  process.env.LOG_LEVEL = 'silent';

  if (!process.env.MONGOMS_VERSION) {
    const binDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
    if (fs.existsSync(binDir)) {
      const match = fs.readdirSync(binDir).find((f) => /^mongod-.*-(\d+\.\d+\.\d+)/.test(f));
      if (match) {
        const ver = match.match(/(\d+\.\d+\.\d+)/)?.[1];
        if (ver) process.env.MONGOMS_VERSION = ver;
      }
    }
  }
}
