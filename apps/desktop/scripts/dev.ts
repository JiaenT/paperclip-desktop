import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { build } from 'esbuild';

async function dev() {
  const server = await createServer({ configFile: './vite.config.ts' });
  await server.listen();
  const url = server.resolvedUrls?.local?.[0] || 'http://localhost:5173';

  await Promise.all([
    build({
      entryPoints: ['electron/main/index.ts'],
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron'],
      outfile: 'dist-electron/main/index.cjs',
      sourcemap: true,
    }),
    build({
      entryPoints: ['electron/preload/index.ts'],
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron'],
      outfile: 'dist-electron/preload/index.cjs',
      sourcemap: true,
    }),
  ]);

  const child = spawn('npx', ['electron', '.'], {
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: url,
    },
    stdio: 'inherit',
  });

  const cleanup = () => {
    child.kill('SIGTERM');
    void server.close();
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  child.on('exit', (code) => {
    void server.close();
    process.exit(code ?? 0);
  });
}

dev().catch((err) => {
  console.error(err);
  process.exit(1);
});
