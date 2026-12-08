import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { safeStorage } from 'electron';

export type DesktopMode = 'local-dev' | 'cloud';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface DesktopStoredConfig {
  nodeId: string;
  mode: DesktopMode;
  controlPlaneUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  theme: ThemeMode;
  customPaths: {
    codex?: string;
    antigravity?: string;
    git?: string;
  };
  encryptedToken?: string;
  fallbackDevToken?: string;
}

export interface DesktopPublicConfig {
  nodeId: string;
  mode: DesktopMode;
  controlPlaneUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  theme: ThemeMode;
  customPaths: {
    codex?: string;
    antigravity?: string;
    git?: string;
  };
  hasAuthToken: boolean;
}

export const DEFAULT_LOCAL_CONTROL_PLANE_URL = 'http://127.0.0.1:3100';
export const LOCAL_DEV_CLIENT_TOKEN = 'opc-local-dev-token';

export function resolveDesktopConfigPath(): string {
  return path.join(os.homedir(), '.opc', 'desktop-config.json');
}

function defaultStoredConfig(): DesktopStoredConfig {
  return {
    nodeId: randomUUID(),
    mode: 'local-dev',
    controlPlaneUrl: DEFAULT_LOCAL_CONTROL_PLANE_URL,
    supabaseUrl: '',
    supabaseAnonKey: '',
    theme: 'system',
    customPaths: {},
  };
}

export function loadDesktopConfig(): DesktopStoredConfig {
  const filePath = resolveDesktopConfigPath();
  if (!existsSync(filePath)) {
    const initial = defaultStoredConfig();
    saveDesktopConfig(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<DesktopStoredConfig>;
    const defaults = defaultStoredConfig();
    return {
      ...defaults,
      ...parsed,
      nodeId: parsed.nodeId || defaults.nodeId,
      customPaths: {
        ...defaults.customPaths,
        ...(parsed.customPaths ?? {}),
      },
    };
  } catch {
    const fallback = defaultStoredConfig();
    saveDesktopConfig(fallback);
    return fallback;
  }
}

export function saveDesktopConfig(config: DesktopStoredConfig): void {
  const filePath = resolveDesktopConfigPath();
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(config, null, 2) + '\n', 'utf8');
}

export function readDesktopAuthToken(config: DesktopStoredConfig): string | null {
  if (config.encryptedToken) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        const buffer = Buffer.from(config.encryptedToken, 'base64');
        return safeStorage.decryptString(buffer);
      }
    } catch {
      return null;
    }
  }
  if (config.mode === 'local-dev') {
    return config.fallbackDevToken || LOCAL_DEV_CLIENT_TOKEN;
  }
  return config.fallbackDevToken || null;
}

export function writeDesktopAuthToken(
  config: DesktopStoredConfig,
  token: string | null,
): DesktopStoredConfig {
  const next = { ...config };
  if (!token) {
    delete next.encryptedToken;
    delete next.fallbackDevToken;
    saveDesktopConfig(next);
    return next;
  }
  if (safeStorage.isEncryptionAvailable()) {
    next.encryptedToken = safeStorage.encryptString(token).toString('base64');
    delete next.fallbackDevToken;
  } else {
    next.fallbackDevToken = token;
  }
  saveDesktopConfig(next);
  return next;
}

export function toPublicConfig(config: DesktopStoredConfig): DesktopPublicConfig {
  const token = readDesktopAuthToken(config);
  return {
    nodeId: config.nodeId,
    mode: config.mode,
    controlPlaneUrl: config.controlPlaneUrl,
    supabaseUrl: config.supabaseUrl,
    supabaseAnonKey: config.supabaseAnonKey,
    theme: config.theme,
    customPaths: config.customPaths,
    hasAuthToken: Boolean(token),
  };
}

export function toControlPlaneWsUrl(httpUrl: string, wsPath: '/ws/node' | '/ws/live'): string {
  const parsed = new URL(httpUrl);
  parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  parsed.pathname = wsPath;
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString();
}
