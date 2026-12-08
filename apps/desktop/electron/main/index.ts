import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { BrowserWindow, app, ipcMain, nativeTheme, shell } from 'electron';
import log from 'electron-log/main.js';
import { PaperclipBackendManager } from './backend-manager.js';
import {
  loadDesktopConfig,
  normalizeDesktopLocalePreference,
  resolveDesktopHomeDir,
  resolveDesktopLocale,
  saveDesktopConfig,
  type DesktopLocalePreference,
} from './config.js';
import { installApplicationMenu } from './menu.js';
import { startDesktopUiProxyServer, type DesktopUiProxyServer } from './proxy-server.js';
import {
  captureLoginShellEnv,
  detectCodexAndAntigravity,
  findNode24PlusBinary,
  findPaperclipCliBinary,
} from './shell-env.js';
import { createAppTray, type TrayController } from './tray.js';

let mainWindow: BrowserWindow | null = null;
let tray: TrayController | null = null;
let proxyServer: DesktopUiProxyServer | null = null;
let backendManager: PaperclipBackendManager | null = null;
let shellEnv: NodeJS.ProcessEnv = process.env;
let isQuitting = false;

function resolveUiDistDir(): string {
  const staged = path.join(__dirname, '../../ui-dist');
  if (existsSync(path.join(staged, 'index.html'))) return staged;
  const workspaceUiDist = path.resolve(__dirname, '../../../../ui/dist');
  return workspaceUiDist;
}

function resolveConnectHtmlPath(): string {
  const distCandidate = path.join(__dirname, 'connect.html');
  if (existsSync(distCandidate)) return distCandidate;
  return path.resolve(__dirname, '../../electron/connect.html');
}

function isExternalUrl(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'file:') return false;
    if (proxyServer && targetUrl.startsWith(proxyServer.url)) return false;
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return false;
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function buildStateSnapshot() {
  const config = loadDesktopConfig();
  const resolvedLocale = resolveDesktopLocale(config.locale, app.getLocale());
  const [node24, paperclipCli, tools] = await Promise.all([
    findNode24PlusBinary(shellEnv),
    Promise.resolve(findPaperclipCliBinary(shellEnv)),
    Promise.resolve(detectCodexAndAntigravity(shellEnv)),
  ]);
  return {
    config,
    resolvedLocale,
    backendStatus: backendManager!.getStatus(),
    diagnostics: {
      node24,
      paperclipCli,
      agyPath: tools.agyPath,
      codexPath: tools.codexPath,
    },
  };
}

async function refreshTrayMenuAndNotifyWindow(): Promise<void> {
  const snapshot = await buildStateSnapshot();
  tray?.update({
    status: snapshot.backendStatus,
    agyPath: snapshot.diagnostics.agyPath,
    codexPath: snapshot.diagnostics.codexPath,
    resolvedLocale: snapshot.resolvedLocale,
  });
  installApplicationMenu({
    localePreference: snapshot.config.locale,
    resolvedLocale: snapshot.resolvedLocale,
    isLocalMode: snapshot.config.mode === 'local',
    onOpenSettings: openSettingsWindow,
    onRestartLocalServer: restartLocalServer,
    onSetLocale: (next) => {
      void updateLocalePreference(next);
    },
  });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('desktop:status', snapshot);
  }
}

function loadAppUrl(win: BrowserWindow): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else if (proxyServer) {
    void win.loadURL(proxyServer.url);
  }
}

async function updateLocalePreference(nextLocale: DesktopLocalePreference) {
  const current = loadDesktopConfig();
  saveDesktopConfig({
    ...current,
    locale: normalizeDesktopLocalePreference(nextLocale),
  });
  await refreshTrayMenuAndNotifyWindow();
  return buildStateSnapshot();
}

function openSettingsWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  mainWindow!.show();
  mainWindow!.focus();
  void connectAndOpenIfReady(true);
}

function restartLocalServer() {
  void (async () => {
    await backendManager?.stop();
    await connectAndOpenIfReady(false);
  })();
}

async function connectAndOpenIfReady(openSettingsOnly = false): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed() || !backendManager) return;
  if (openSettingsOnly) {
    void mainWindow.loadFile(resolveConnectHtmlPath());
    await refreshTrayMenuAndNotifyWindow();
    return;
  }
  const config = loadDesktopConfig();
  proxyServer?.setTargetServerUrl(config.serverUrl);
  const status = await backendManager.ensureRunning(config, shellEnv);
  await refreshTrayMenuAndNotifyWindow();
  if (status.state === 'connected') {
    loadAppUrl(mainWindow);
  } else {
    void mainWindow.loadFile(resolveConnectHtmlPath());
  }
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1120,
    minHeight: 740,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 22, y: 22 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0f19' : '#eef2f8',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isExternalUrl(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  win.on('close', (event) => {
    if (!isQuitting && process.platform === 'darwin') {
      event.preventDefault();
      win.hide();
    }
  });

  mainWindow = win;
  return win;
}

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.setName('Paperclip Desktop');
  app.setAsDefaultProtocolClient('paperclip');

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    shellEnv = await captureLoginShellEnv();
    const config = loadDesktopConfig();
    backendManager = new PaperclipBackendManager(config);

    if (!process.env.VITE_DEV_SERVER_URL) {
      proxyServer = await startDesktopUiProxyServer({
        uiDistDir: resolveUiDistDir(),
        targetServerUrl: config.serverUrl,
      });
      log.info(`Desktop UI proxy listening on ${proxyServer.url} -> ${config.serverUrl}`);
    }

    tray = createAppTray({
      onShowWindow: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          const win = createMainWindow();
          void connectAndOpenIfReady(false).then(() => win.show());
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
      },
      onOpenSettings: openSettingsWindow,
      onRestartLocalServer: restartLocalServer,
      onQuit: () => app.quit(),
    });
    await refreshTrayMenuAndNotifyWindow();

    ipcMain.handle('desktop:get-state', () => buildStateSnapshot());
    ipcMain.handle('desktop:set-locale', async (_event, nextLocale: DesktopLocalePreference) =>
      updateLocalePreference(nextLocale),
    );
    ipcMain.handle(
      'desktop:save-config',
      async (_event, payload: { mode: 'local' | 'remote'; serverUrl: string }) => {
        const trimmedUrl = payload.serverUrl.trim().replace(/\/+$/, '');
        let parsedServerUrl: URL;
        try {
          parsedServerUrl = new URL(trimmedUrl);
        } catch {
          throw new Error('Invalid Paperclip Server URL (expected http:// or https://)');
        }
        if (parsedServerUrl.protocol !== 'http:' && parsedServerUrl.protocol !== 'https:') {
          throw new Error('Invalid Paperclip Server URL (expected http:// or https://)');
        }
        const current = loadDesktopConfig();
        const next = {
          ...current,
          mode: payload.mode,
          serverUrl: parsedServerUrl.origin,
        };
        saveDesktopConfig(next);
        proxyServer?.setTargetServerUrl(next.serverUrl);
        await backendManager?.stop();
        const status = await backendManager!.ensureRunning(next, shellEnv);
        await refreshTrayMenuAndNotifyWindow();
        if (status.state === 'connected' && mainWindow && !mainWindow.isDestroyed()) {
          loadAppUrl(mainWindow);
        }
        return buildStateSnapshot();
      },
    );
    ipcMain.handle('desktop:retry-connect', async () => {
      const latest = loadDesktopConfig();
      const status = await backendManager!.ensureRunning(latest, shellEnv);
      await refreshTrayMenuAndNotifyWindow();
      if (status.state === 'connected' && mainWindow && !mainWindow.isDestroyed()) {
        loadAppUrl(mainWindow);
      }
      return buildStateSnapshot();
    });
    ipcMain.handle('desktop:open-app', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        loadAppUrl(mainWindow);
      }
    });
    ipcMain.handle('desktop:open-config-dir', async () => {
      const dir = resolveDesktopHomeDir();
      mkdirSync(dir, { recursive: true });
      await shell.openPath(dir);
      return dir;
    });

    const win = createMainWindow();
    void win.loadFile(resolveConnectHtmlPath());
    await connectAndOpenIfReady(false);
  });

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
      void connectAndOpenIfReady(false);
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', async (event) => {
    if (isQuitting) return;
    isQuitting = true;
    event.preventDefault();
    try {
      await backendManager?.stop();
      await proxyServer?.stop();
      tray?.destroy();
    } finally {
      app.exit(0);
    }
  });
}
