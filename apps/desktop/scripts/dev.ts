import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const uiRoot = path.resolve(desktopRoot, '../../ui');

async function dev() {
  mkdirSync(path.join(desktopRoot, 'dist-electron/main'), { recursive: true });
  mkdirSync(path.join(desktopRoot, 'dist-electron/preload'), { recursive: true });

  await Promise.all([
    build({
      entryPoints: [path.join(desktopRoot, 'electron/main/index.ts')],
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron'],
      outfile: path.join(desktopRoot, 'dist-electron/main/index.cjs'),
      sourcemap: true,
    }),
    build({
      entryPoints: [path.join(desktopRoot, 'electron/preload/index.ts')],
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
      external: ['electron'],
      outfile: path.join(desktopRoot, 'dist-electron/preload/index.cjs'),
      sourcemap: true,
    }),
  ]);
  copyFileSync(
    path.join(desktopRoot, 'electron/connect.html'),
    path.join(desktopRoot, 'dist-electron/main/connect.html'),
  );

  const viteProc = spawn('pnpm', ['--dir', uiRoot, 'dev', '--port', '5173', '--strictPort'], {
    stdio: 'inherit',
  });

  const devUrl = 'http://localhost:5173';
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(devUrl);
      if (res.ok) break;
    } catch {
      // Wait for Vite dev server
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  const electronProc = spawn('npx', ['electron', '.'], {
    cwd: desktopRoot,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
    },
    stdio: 'inherit',
  });

  const cleanup = () => {
    electronProc.kill('SIGTERM');
    viteProc.kill('SIGTERM');
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  electronProc.on('exit', (code) => {
    viteProc.kill('SIGTERM');
    process.exit(code ?? 0);
  });
}

dev().catch((err) => {
  console.error(err);
  process.exit(1);
});
