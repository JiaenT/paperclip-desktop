import { BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import type { LocalNodeDaemon } from '@opc/local-node';
import {
  loadDesktopConfig,
  readDesktopAuthToken,
  saveDesktopConfig,
  toControlPlaneWsUrl,
  toPublicConfig,
  writeDesktopAuthToken,
  type DesktopMode,
  type ThemeMode,
} from './config.js';

export interface SaveSettingsPayload {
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
  authToken?: string | null;
}

export function registerIpcHandlers(deps: {
  getWindow: () => BrowserWindow | null;
  nodeDaemon: LocalNodeDaemon;
  ensureControlPlaneForMode: (mode: DesktopMode, url: string) => Promise<void>;
}): void {
  ipcMain.handle('opc:get-bootstrap', async () => {
    const config = loadDesktopConfig();
    const authToken = readDesktopAuthToken(config);
    return {
      config: toPublicConfig(config),
      authToken,
      nodeStatus: deps.nodeDaemon.getStatus(),
    };
  });

  ipcMain.handle('opc:detect-env', async () => {
    const capabilities = await deps.nodeDaemon.refreshCapabilities();
    return capabilities;
  });

  ipcMain.handle('opc:pick-directory', async () => {
    const win = deps.getWindow();
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('opc:save-settings', async (_event, payload: SaveSettingsPayload) => {
    let config = loadDesktopConfig();
    config = {
      ...config,
      mode: payload.mode,
      controlPlaneUrl: payload.controlPlaneUrl.trim().replace(/\/+$/, ''),
      supabaseUrl: payload.supabaseUrl.trim().replace(/\/+$/, ''),
      supabaseAnonKey: payload.supabaseAnonKey.trim(),
      theme: payload.theme,
      customPaths: {
        ...(payload.customPaths.codex?.trim() ? { codex: payload.customPaths.codex.trim() } : {}),
        ...(payload.customPaths.antigravity?.trim()
          ? { antigravity: payload.customPaths.antigravity.trim() }
          : {}),
        ...(payload.customPaths.git?.trim() ? { git: payload.customPaths.git.trim() } : {}),
      },
    };
    saveDesktopConfig(config);

    if (payload.authToken !== undefined) {
      config = writeDesktopAuthToken(config, payload.authToken);
    }

    nativeTheme.themeSource = config.theme;
    await deps.ensureControlPlaneForMode(config.mode, config.controlPlaneUrl);

    const authToken = readDesktopAuthToken(config) ?? undefined;
    await deps.nodeDaemon.updateConnection({
      controlPlaneWsUrl: toControlPlaneWsUrl(config.controlPlaneUrl, '/ws/node'),
      authToken,
      customPaths: config.customPaths,
    });

    return {
      config: toPublicConfig(config),
      authToken: authToken ?? null,
      nodeStatus: deps.nodeDaemon.getStatus(),
    };
  });

  ipcMain.handle('opc:set-theme', async (_event, theme: ThemeMode) => {
    const config = loadDesktopConfig();
    config.theme = theme;
    saveDesktopConfig(config);
    nativeTheme.themeSource = theme;
    return theme;
  });

  ipcMain.handle('opc:open-external', async (_event, url: string) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Refused external URL with unsupported protocol: ${parsed.protocol}`);
    }
    await shell.openExternal(parsed.toString());
    return true;
  });

  ipcMain.handle('opc:start-oauth', async (_event, provider: 'github' | 'google') => {
    const config = loadDesktopConfig();
    if (!config.supabaseUrl) {
      throw new Error('Configure your Supabase Project URL in Settings before signing in.');
    }
    const authUrl = new URL(`${config.supabaseUrl.replace(/\/+$/, '')}/auth/v1/authorize`);
    authUrl.searchParams.set('provider', provider);
    authUrl.searchParams.set('redirect_to', 'opc://auth/callback');
    await shell.openExternal(authUrl.toString());
    return authUrl.toString();
  });

  ipcMain.handle('opc:node-reconnect', async () => {
    deps.nodeDaemon.reconnectNow();
    return deps.nodeDaemon.getStatus();
  });

  ipcMain.handle('opc:get-run-log', async (_event, runId: string) => {
    return deps.nodeDaemon.getLogBuffer().readChunks(runId);
  });
}
