import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedEnv: NodeJS.ProcessEnv | null = null;

function fallbackPathEntries(homeDir: string): string[] {
  return [
    path.join(homeDir, '.local', 'bin'),
    path.join(homeDir, '.antigravity', 'antigravity', 'bin'),
    path.join(homeDir, '.gemini', 'antigravity-cli', 'bin'),
    path.join(homeDir, '.npm-global', 'bin'),
    path.join(homeDir, '.opc', 'bin'),
    path.join(homeDir, 'Library', 'pnpm'),
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
}

/**
 * Merges PATH entries while preserving order and removing duplicates.
 */
export function mergePathEntries(...pathLists: Array<string | undefined>): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const list of pathLists) {
    if (!list) continue;
    for (const entry of list.split(path.delimiter)) {
      const trimmed = entry.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result.join(path.delimiter);
}

/**
 * Parses null-separated `env -0` output into a key/value map.
 */
export function parseNullEnvOutput(raw: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const entry of raw.split('\0')) {
    if (!entry) continue;
    const eqIndex = entry.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = entry.slice(0, eqIndex);
    const value = entry.slice(eqIndex + 1);
    parsed[key] = value;
  }
  return parsed;
}

export interface CaptureShellEnvOptions {
  forceRefresh?: boolean;
  timeoutMs?: number;
  shellPath?: string;
}

/**
 * Captures the user's real login shell environment on macOS/Linux so GUI-launched
 * Electron apps inherit Homebrew, ~/.local/bin, nvm/fnm/volta, and user CLI tools.
 */
export async function captureLoginShellEnv(
  options: CaptureShellEnvOptions = {},
): Promise<NodeJS.ProcessEnv> {
  if (cachedEnv && !options.forceRefresh) {
    return { ...cachedEnv };
  }

  const homeDir = os.homedir();
  const baseEnv: NodeJS.ProcessEnv = { ...process.env };
  const shell = options.shellPath || process.env.SHELL || '/bin/zsh';
  const timeoutMs = options.timeoutMs ?? 4_000;

  let shellEnv: Record<string, string> = {};
  if (process.platform === 'darwin' || process.platform === 'linux') {
    try {
      const { stdout } = await execFileAsync(shell, ['-lic', 'env -0'], {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          ...baseEnv,
          TERM: baseEnv.TERM || 'xterm-256color',
        },
      });
      shellEnv = parseNullEnvOutput(stdout);
    } catch {
      // Fall back gracefully to current process.env + standard macOS tool paths.
      shellEnv = {};
    }
  }

  const mergedPath = mergePathEntries(
    shellEnv.PATH,
    baseEnv.PATH,
    fallbackPathEntries(homeDir).join(path.delimiter),
  );

  const merged: NodeJS.ProcessEnv = {
    ...baseEnv,
    ...shellEnv,
    PATH: mergedPath,
  };

  Object.assign(process.env, merged);
  cachedEnv = { ...merged };
  return { ...merged };
}

export function clearCachedLoginShellEnv(): void {
  cachedEnv = null;
}
