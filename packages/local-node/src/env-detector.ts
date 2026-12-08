import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { HarnessDetection, HarnessKind, NodeCapabilities, ToolDetection } from '@opc/shared';
import { captureLoginShellEnv } from './shell-env.js';

const execFileAsync = promisify(execFile);

export interface CustomBinaryPaths {
  antigravity?: string;
  codex?: string;
  git?: string;
  node?: string;
}

function isExecutableFile(candidate: string): boolean {
  try {
    accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveCandidates(
  binaryName: string,
  customPath: string | undefined,
  extraCandidates: string[],
  envPath: string | undefined,
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (p: string | undefined) => {
    const trimmed = p?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    candidates.push(trimmed);
  };

  push(customPath);
  if (envPath) {
    for (const dir of envPath.split(path.delimiter)) {
      if (dir.trim()) push(path.join(dir.trim(), binaryName));
    }
  }
  for (const extra of extraCandidates) {
    push(extra);
  }
  return candidates;
}

async function readBinaryVersion(
  binPath: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      timeout: 3_000,
      env,
      maxBuffer: 256 * 1024,
    });
    const text = (stdout || stderr).trim();
    if (!text) return null;
    const firstLine = text.split(/\r?\n/)[0]?.trim() ?? '';
    return firstLine || null;
  } catch {
    return null;
  }
}

async function probeBinary(
  binaryName: string,
  customPath: string | undefined,
  extraCandidates: string[],
  versionArgs: string[],
  env: NodeJS.ProcessEnv,
): Promise<ToolDetection> {
  const candidates = resolveCandidates(binaryName, customPath, extraCandidates, env.PATH);
  const foundPath = candidates.find((candidate) => isExecutableFile(candidate)) ?? null;
  if (!foundPath) {
    return {
      installed: false,
      path: null,
      version: null,
      error: `${binaryName} not found in login PATH or standard directories`,
    };
  }
  const version = await readBinaryVersion(foundPath, versionArgs, env);
  return {
    installed: true,
    path: foundPath,
    version,
  };
}

function detectHarnessAuth(harness: HarnessKind, homeDir: string, env: NodeJS.ProcessEnv): {
  authConfigured: boolean;
  authHint: string;
} {
  if (harness === 'antigravity') {
    if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) {
      return { authConfigured: true, authHint: 'Google/Gemini API key present in environment' };
    }
    const agyDirs = [
      path.join(homeDir, '.gemini', 'antigravity-cli'),
      path.join(homeDir, '.gemini'),
      path.join(homeDir, '.antigravity'),
    ];
    const matched = agyDirs.find((dir) => existsSync(dir));
    return matched
      ? { authConfigured: true, authHint: `Found local Antigravity config (${matched})` }
      : { authConfigured: false, authHint: 'Run agy once to sign in with Google or set GEMINI_API_KEY' };
  }

  if (env.OPENAI_API_KEY) {
    return { authConfigured: true, authHint: 'OPENAI_API_KEY present in environment' };
  }
  const codexAuth = path.join(homeDir, '.codex', 'auth.json');
  if (existsSync(codexAuth)) {
    return { authConfigured: true, authHint: `Found Codex credentials (${codexAuth})` };
  }
  const codexConfig = path.join(homeDir, '.codex', 'config.toml');
  if (existsSync(codexConfig)) {
    return { authConfigured: true, authHint: `Found Codex config (${codexConfig}); verify auth.json` };
  }
  return { authConfigured: false, authHint: 'Install Codex CLI and run `codex login`' };
}

/**
 * Probes Git, Node, Codex, and Antigravity (`agy`) using the captured login shell PATH.
 */
export async function detectLocalEnvironment(
  customPaths: CustomBinaryPaths = {},
  overrideEnv?: NodeJS.ProcessEnv,
): Promise<NodeCapabilities> {
  const env = overrideEnv ? { ...overrideEnv } : await captureLoginShellEnv();
  const homeDir = os.homedir();

  const [git, node, agyTool, codexTool] = await Promise.all([
    probeBinary(
      'git',
      customPaths.git,
      ['/opt/homebrew/bin/git', '/usr/local/bin/git', '/usr/bin/git'],
      ['--version'],
      env,
    ),
    probeBinary(
      'node',
      customPaths.node,
      ['/opt/homebrew/bin/node', '/usr/local/bin/node'],
      ['-v'],
      env,
    ),
    probeBinary(
      'agy',
      customPaths.antigravity,
      [
        path.join(homeDir, '.local', 'bin', 'agy'),
        path.join(homeDir, '.antigravity', 'antigravity', 'bin', 'agy'),
        path.join(homeDir, '.gemini', 'antigravity-cli', 'bin', 'agy'),
        path.join(homeDir, '.opc', 'bin', 'agy'),
      ],
      ['--version'],
      env,
    ),
    probeBinary(
      'codex',
      customPaths.codex,
      [
        path.join(homeDir, '.npm-global', 'bin', 'codex'),
        '/opt/homebrew/bin/codex',
        '/usr/local/bin/codex',
        '/Applications/Codex.app/Contents/Resources/codex',
        path.join(homeDir, '.opc', 'bin', 'codex'),
      ],
      ['--version'],
      env,
    ),
  ]);

  const agyAuth = detectHarnessAuth('antigravity', homeDir, env);
  const codexAuth = detectHarnessAuth('codex', homeDir, env);

  return {
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    nodeVersion: node.version ?? process.version,
    git,
    harnesses: {
      antigravity: {
        harness: 'antigravity',
        ...agyTool,
        ...agyAuth,
      } satisfies HarnessDetection,
      codex: {
        harness: 'codex',
        ...codexTool,
        ...codexAuth,
      } satisfies HarnessDetection,
    },
    detectedAt: new Date().toISOString(),
  };
}
