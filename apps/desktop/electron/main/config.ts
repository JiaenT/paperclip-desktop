import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ServerMode = 'local' | 'remote';

export interface DesktopConfig {
  mode: ServerMode;
  serverUrl: string;
  autoStartLocalServer: boolean;
  supabaseEnvPath: string;
}

export const DEFAULT_LOCAL_SERVER_URL = 'http://127.0.0.1:3100';

export function resolveDesktopHomeDir(): string {
  return path.join(os.homedir(), '.paperclip-desktop');
}

export function resolveDesktopConfigPath(): string {
  return path.join(resolveDesktopHomeDir(), 'config.json');
}

export function defaultDesktopConfig(): DesktopConfig {
  return {
    mode: 'local',
    serverUrl: DEFAULT_LOCAL_SERVER_URL,
    autoStartLocalServer: true,
    supabaseEnvPath: path.join(resolveDesktopHomeDir(), 'supabase.env'),
  };
}

export function loadDesktopConfig(): DesktopConfig {
  const filePath = resolveDesktopConfigPath();
  const defaults = defaultDesktopConfig();
  if (!existsSync(filePath)) {
    saveDesktopConfig(defaults);
    return defaults;
  }
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<DesktopConfig>;
    return {
      mode: raw.mode === 'remote' ? 'remote' : 'local',
      serverUrl: (raw.serverUrl || defaults.serverUrl).trim().replace(/\/+$/, ''),
      autoStartLocalServer: raw.autoStartLocalServer !== false,
      supabaseEnvPath: raw.supabaseEnvPath || defaults.supabaseEnvPath,
    };
  } catch {
    saveDesktopConfig(defaults);
    return defaults;
  }
}

export function saveDesktopConfig(config: DesktopConfig): void {
  const filePath = resolveDesktopConfigPath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(
    filePath,
    JSON.stringify(
      {
        ...config,
        serverUrl: config.serverUrl.trim().replace(/\/+$/, ''),
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
}

/**
 * Parses a KEY=VALUE .env file without mutating process.env globally.
 */
export function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {};
  const result: Record<string, string> = {};
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}
