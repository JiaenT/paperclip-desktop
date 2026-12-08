import dotenv from 'dotenv';
import { createControlPlaneServer } from './server.js';

export * from './auth.js';
export * from './config.js';
export * from './node-hub.js';
export * from './routes.js';
export * from './server.js';
export * from './storage.js';
export * from './store.js';

async function main() {
  dotenv.config();
  const controlPlane = createControlPlaneServer();
  const info = await controlPlane.start();
  console.log(
    `OPC Control Plane listening on ${info.url} (mode: ${
      controlPlane.config.localDev && !controlPlane.config.supabaseUrl ? 'local-dev' : 'supabase'
    })`,
  );

  const shutdown = async () => {
    await controlPlane.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isEntry =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('/apps/control-plane/src/index.ts') ||
    process.argv[1].endsWith('/apps/control-plane/dist/index.js'));

if (isEntry) {
  main().catch((err) => {
    console.error('Failed to start OPC Control Plane:', err);
    process.exit(1);
  });
}
