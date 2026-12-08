import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const upstreamUiDist = path.resolve(desktopRoot, '../../ui/dist');
const targetUiDist = path.join(desktopRoot, 'ui-dist');

if (!existsSync(path.join(upstreamUiDist, 'index.html'))) {
  throw new Error(`Real Paperclip ui/dist not found at ${upstreamUiDist}. Run pnpm --filter @paperclipai/ui build first.`);
}

rmSync(targetUiDist, { recursive: true, force: true });
mkdirSync(targetUiDist, { recursive: true });
cpSync(upstreamUiDist, targetUiDist, { recursive: true });
console.log(`✓ Staged ui/dist -> ${targetUiDist}`);
