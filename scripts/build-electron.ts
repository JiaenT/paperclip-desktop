import { build } from 'esbuild';

await build({
  entryPoints: ['electron/main/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  external: ['electron'],
  outfile: 'dist-electron/main/index.js',
});

console.log('✓ Electron build complete');
