import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

mkdirSync('dist-electron/main', { recursive: true });
mkdirSync('dist-electron/preload', { recursive: true });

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
    logLevel: 'info',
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
    logLevel: 'info',
  }),
]);

console.log('✓ Electron main & preload built to dist-electron/');
