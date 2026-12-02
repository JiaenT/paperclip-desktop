import { spawn } from 'child_process';
import { createServer } from 'vite';

async function dev() {
  const server = await createServer({ configFile: './vite.config.ts' });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] || 'http://localhost:5173';
  
  spawn('npx', ['electron', '.'], {
    env: { ...process.env, VITE_DEV_SERVER_URL: url },
    stdio: 'inherit',
  });
}

dev();
