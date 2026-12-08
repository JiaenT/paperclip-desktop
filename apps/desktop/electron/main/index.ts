import { createControlPlaneServer, type ControlPlaneServer } from '@opc/control-plane';
import { LocalNodeDaemon, captureLoginShellEnv } from '@opc/local-node';
import { BrowserWindow, app, dialog, nativeTheme, shell } from 'electron';
import log from 'electron-log/main.js';
import path from 'node:path';
import {
  DEFAULT_LOCAL_CONTROL_PLANE_URL,
  loadDesktopConfig,
  readDesktopAuthToken,
  toControlPlaneWsUrl,
  writeDesktopAuthToken,
  type DesktopMode,
} from './config.js';
import { registerIpcHandlers } from './ipc.js';
import { createAppTray, type TrayController } from './tray.js';

let mainWindow: BrowserWindow | null = null;
let tray: TrayController | null = null;
let embeddedServer: ControlPlaneServer | null = null;
let nodeDaemon: LocalNodeDaemon | null = null;
let isQuitting = false;
let pendingDeepLinkUrl: string | null = null;

function isSafeExternalNavigation(targetUrl: string): boolean {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'file:') return false;
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && targetUrl.startsWith(devUrl)) return false;
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function isHealthOk(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/health`, {
      signal: AbortSignal.timeout(1_200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureControlPlaneForMode(mode: DesktopMode, url: string): Promise<void> {
  if (mode !== 'local-dev') return;
  if (embeddedServer) return;
  const target = url || DEFAULT_LOCAL_CONTROL_PLANE_URL;
  if (await isHealthOk(target)) return;

  const parsed = new URL(target);
  const port = Number(parsed.port) || 3100;
  const host = parsed.hostname || '127.0.0.1';
  embeddedServer = createControlPlaneServer({
    port,
    host,
    localDev: true,
    databaseUrl: null,
    supabaseUrl: null,
  });
  await embeddedServer.start();
  log.info(`Embedded local-dev Control Plane started at ${target}`);
}

function parseOAuthCallbackToken(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'opc:') return null;
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const token =
      hashParams.get('access_token') ||
      parsed.searchParams.get('access_token') ||
      parsed.searchParams.get('token');
    return token?.trim() || null;
  } catch {
    return null;
  }
}

function handleDeepLink(rawUrl: string): void {
  const token = parseOAuthCallbackToken(rawUrl);
  if (!token) return;

  const config = loadDesktopConfig();
  writeDesktopAuthToken(config, token);

  if (nodeDaemon) {
    void nodeDaemon.updateConnection({
      controlPlaneWsUrl: toControlPlaneWsUrl(config.controlPlaneUrl, '/ws/node'),
      authToken: token,
      customPaths: config.customPaths,
    });
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('opc:auth-callback', { token });
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0e14' : '#eef1f6',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalNavigation(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isSafeExternalNavigation(url)) {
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

  if (process.env.VITE_DEV_SERVER_URL) {
    void win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow = win;
  return win;
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.setName('OPC Studio');
  app.setAsDefaultProtocolClient('opc');

  app.on('open-url', (event, url) => {
    event.preventDefault();
    if (app.isReady()) {
      handleDeepLink(url);
    } else {
      pendingDeepLinkUrl = url;
    }
  });

  app.on('second-instance', (_event, argv) => {
    const deepLinkArg = argv.find((arg) => arg.startsWith('opc://'));
    if (deepLinkArg) handleDeepLink(deepLinkArg);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await captureLoginShellEnv();
    const config = loadDesktopConfig();
    nativeTheme.themeSource = config.theme;

    await ensureControlPlaneForMode(config.mode, config.controlPlaneUrl);
    const authToken = readDesktopAuthToken(config) ?? undefined;

    nodeDaemon = new LocalNodeDaemon({
      nodeId: config.nodeId,
      controlPlaneWsUrl: toControlPlaneWsUrl(config.controlPlaneUrl, '/ws/node'),
      authToken,
      customPaths: config.customPaths,
    });

    tray = createAppTray({
      onShowWindow: () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createWindow();
        } else {
          mainWindow.show();
          mainWindow.focus();
        }
      },
      onReconnectNode: () => nodeDaemon?.reconnectNow(),
      onQuit: () => {
        app.quit();
      },
    });

    nodeDaemon.on('status', (status) => {
      tray?.update(status);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('opc:node-status', status);
      }
    });

    nodeDaemon.on('chunk', (chunk) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('opc:run-chunk', chunk);
      }
    });

    registerIpcHandlers({
      getWindow: () => mainWindow,
      nodeDaemon,
      ensureControlPlaneForMode,
    });

    await nodeDaemon.start();
    createWindow();

    if (pendingDeepLinkUrl) {
      handleDeepLink(pendingDeepLinkUrl);
      pendingDeepLinkUrl = null;
    }
  });

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', async (event) => {
    if (isQuitting) return;

    const activeCount = nodeDaemon?.getStatus().activeRunIds.length ?? 0;
    if (activeCount > 0 && mainWindow && !mainWindow.isDestroyed()) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Cancel', 'Stop Active Runs & Quit'],
        defaultId: 0,
        cancelId: 0,
        title: 'Active Agent Runs in Progress',
        message: `${activeCount} local agent run(s) are currently executing.`,
        detail: 'Quitting OPC Studio will terminate running Codex/Antigravity processes.',
      });
      if (choice === 0) {
        event.preventDefault();
        return;
      }
    }

    isQuitting = true;
    event.preventDefault();
    try {
      await nodeDaemon?.stop();
      await embeddedServer?.stop();
      tray?.destroy();
    } finally {
      app.exit(0);
    }
  });
}
