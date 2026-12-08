import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedEnv: NodeJS.ProcessEnv | null = null;

function fallbackPathEntries(homeDir: string): string[] {
  return [
    path.join(homeDir, '.local', 'bin'),
    path.join(homeDir, '.npm-global', 'bin'),
    path.join(homeDir, '.antigravity', 'antigravity', 'bin'),
    path.join(homeDir, '.gemini', 'antigravity-cli', 'bin'),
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

export function mergePathEntries(...pathLists: Array<string | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of pathLists) {
    if (!list) continue;
    for (const part of list.split(path.delimiter)) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.join(path.delimiter);
}

export function parseNullEnvOutput(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of raw.split('\0')) {
    if (!entry) continue;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    result[entry.slice(0, eq)] = entry.slice(eq + 1);
  }
  return result;
}

export function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function isNode24PlusVersion(versionStr: string): boolean {
  const match = versionStr.trim().match(/^v?(\d+)\.(\d+)\.(\d+)/);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 24 || (major === 24 && minor >= 11);
}

export async function captureLoginShellEnv(
  options: { forceRefresh?: boolean; timeoutMs?: number; shellPath?: string } = {},
): Promise<NodeJS.ProcessEnv> {
  if (cachedEnv && !options.forceRefresh) {
    return { ...cachedEnv };
  }

  const homeDir = os.homedir();
  const baseEnv: NodeJS.ProcessEnv = { ...process.env };
  const shell = options.shellPath || process.env.SHELL || '/bin/zsh';
  let shellEnv: Record<string, string> = {};

  if (process.platform === 'darwin' || process.platform === 'linux') {
    try {
      const { stdout } = await execFileAsync(shell, ['-lic', 'env -0'], {
        timeout: options.timeoutMs ?? 4_000,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...baseEnv, TERM: baseEnv.TERM || 'xterm-256color' },
      });
      shellEnv = parseNullEnvOutput(stdout);
    } catch {
      shellEnv = {};
    }
  }

  const merged: NodeJS.ProcessEnv = {
    ...baseEnv,
    ...shellEnv,
    PATH: mergePathEntries(
      shellEnv.PATH,
      baseEnv.PATH,
      fallbackPathEntries(homeDir).join(path.delimiter),
    ),
  };
  Object.assign(process.env, merged);
  cachedEnv = { ...merged };
  return { ...merged };
}

function listSubdirBinaries(baseDir: string, binaryRelative: string): string[] {
  if (!existsSync(baseDir)) return [];
  try {
    return readdirSync(baseDir)
      .sort()
      .reverse()
      .map((entry) => path.join(baseDir, entry, binaryRelative));
  } catch {
    return [];
  }
}

export async function findNode24PlusBinary(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ path: string; version: string } | null> {
  const homeDir = os.homedir();
  const candidates = new Set<string>([
    ...listSubdirBinaries('/opt/homebrew/Cellar/node', 'bin/node'),
    ...listSubdirBinaries('/usr/local/Cellar/node', 'bin/node'),
    ...listSubdirBinaries(path.join(homeDir, '.nvm', 'versions', 'node'), 'bin/node'),
    ...listSubdirBinaries(path.join(homeDir, '.fnm', 'node-versions'), 'installation/bin/node'),
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
  ]);

  if (env.PATH) {
    for (const dir of env.PATH.split(path.delimiter)) {
      if (dir.trim()) candidates.add(path.join(dir.trim(), 'node'));
    }
  }

  for (const candidate of candidates) {
    if (!isExecutable(candidate)) continue;
    try {
      const { stdout } = await execFileAsync(candidate, ['-v'], { timeout: 2_500 });
      const ver = stdout.trim();
      if (isNode24PlusVersion(ver)) {
        return { path: candidate, version: ver };
      }
    } catch {
      // Skip invalid candidate
    }
  }
  return null;
}

export function findPaperclipCliBinary(env: NodeJS.ProcessEnv = process.env): string | null {
  const homeDir = os.homedir();
  const candidates: string[] = [];
  if (env.PATH) {
    for (const dir of env.PATH.split(path.delimiter)) {
      if (dir.trim()) candidates.push(path.join(dir.trim(), 'paperclipai'));
    }
  }
  candidates.push(
    path.join(homeDir, '.npm-global', 'bin', 'paperclipai'),
    '/opt/homebrew/bin/paperclipai',
    '/usr/local/bin/paperclipai',
  );

  for (const candidate of candidates) {
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

export function detectCodexAndAntigravity(env: NodeJS.ProcessEnv = process.env): {
  agyPath: string | null;
  codexPath: string | null;
} {
  const homeDir = os.homedir();
  const findFirst = (name: string, extras: string[]) => {
    const list: string[] = [];
    if (env.PATH) {
      for (const dir of env.PATH.split(path.delimiter)) {
        if (dir.trim()) list.push(path.join(dir.trim(), name));
      }
    }
    list.push(...extras);
    return list.find((p) => isExecutable(p)) ?? null;
  };

  return {
    agyPath: findFirst('agy', [
      path.join(homeDir, '.local', 'bin', 'agy'),
      path.join(homeDir, '.antigravity', 'antigravity', 'bin', 'agy'),
      path.join(homeDir, '.gemini', 'antigravity-cli', 'bin', 'agy'),
    ]),
    codexPath: findFirst('codex', [
      path.join(homeDir, '.npm-global', 'bin', 'codex'),
      '/opt/homebrew/bin/codex',
      '/usr/local/bin/codex',
      '/Applications/Codex.app/Contents/Resources/codex',
    ]),
  };
}
