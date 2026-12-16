import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPawServer } from './server';
import { serverPort } from './config';

// Load .env files when present (repo root or apps/server). Node 20.12+ ships process.loadEnvFile.
function loadEnvFiles(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../.env'),
    path.resolve(here, '../../../.env'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) process.loadEnvFile(file);
    } catch {
      // ignore unreadable env files
    }
  }
}
loadEnvFiles();

const port = serverPort();
const server = createPawServer();

server
  .listen(port)
  .then(() => {
    console.log(`[pawpocalypse] listening on http://localhost:${port} (health: /health)`);
  })
  .catch((err) => {
    console.error('[pawpocalypse] failed to start server', err);
    process.exit(1);
  });
