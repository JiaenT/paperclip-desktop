import { Menu, Tray, nativeImage } from 'electron';
import type { BackendStatus } from './backend-manager.js';
import type { DesktopResolvedLocale } from './config.js';

export interface TrayController {
  update(opts: {
    status: BackendStatus;
    agyPath: string | null;
    codexPath: string | null;
    resolvedLocale: DesktopResolvedLocale;
  }): void;
  destroy(): void;
}

const TEMPLATE_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWUlEQVR4nGNgGAWjgP6ASUlJ/P///wyk4L9//54D6Q4MDAyMDIwM/P//P4H6////Z2RgYPhPLAZyGf///38GRRNYGMhiwP///zMwMjAwMDCQov7//79oJgMAJSMf3k1wW9cAAAAASUVORK5CYII=';

export function createAppTray(handlers: {
  onShowWindow: () => void;
  onOpenSettings: () => void;
  onRestartLocalServer: () => void;
  onQuit: () => void;
}): TrayController {
  const icon = nativeImage.createFromDataURL(TEMPLATE_ICON_DATA_URL);
  icon.setTemplateImage(true);

  const tray = new Tray(icon);
  tray.setToolTip('Paperclip Desktop (Liquid Glass UI)');
  tray.setTitle(' Paperclip');

  const renderMenu = (opts?: {
    status: BackendStatus;
    agyPath: string | null;
    codexPath: string | null;
    resolvedLocale: DesktopResolvedLocale;
  }) => {
    const isZh = opts?.resolvedLocale === 'zh-CN';
    const stateLabel = opts
      ? opts.status.state === 'connected'
        ? isZh
          ? '已连接'
          : 'Connected'
        : opts.status.state === 'starting'
          ? isZh
            ? '启动中'
            : 'Starting'
          : opts.status.state
      : isZh
        ? '启动中…'
        : 'Starting…';

    const modeLabel = opts
      ? opts.status.mode === 'remote'
        ? isZh
          ? '云端 Route 2'
          : 'Cloud'
        : isZh
          ? '本地'
          : 'Local'
      : '';

    const statusText = opts ? `${stateLabel} · ${modeLabel}` : stateLabel;
    const toolsText = opts
      ? `${isZh ? '本地工具' : 'Tools'}: agy ${opts.agyPath ? '✓' : '✗'} · codex ${opts.codexPath ? '✓' : '✗'}`
      : isZh
        ? '正在扫描工具…'
        : 'Scanning tools…';

    const menu = Menu.buildFromTemplate([
      {
        label: isZh ? '打开 Paperclip Desktop' : 'Open Paperclip Desktop',
        click: handlers.onShowWindow,
      },
      { type: 'separator' },
      { label: statusText, enabled: false },
      { label: toolsText, enabled: false },
      { type: 'separator' },
      {
        label: isZh ? '服务器设置 / 连接 Supabase 云端…' : 'Server Settings / Connect Supabase Cloud…',
        click: handlers.onOpenSettings,
      },
      {
        label: isZh ? '重启本地服务' : 'Restart Local Server',
        enabled: opts?.status.mode === 'local',
        click: handlers.onRestartLocalServer,
      },
      { type: 'separator' },
      { label: isZh ? '退出 Paperclip Desktop' : 'Quit Paperclip Desktop', click: handlers.onQuit },
    ]);
    tray.setContextMenu(menu);
  };

  tray.on('click', handlers.onShowWindow);
  renderMenu();

  return {
    update(opts) {
      renderMenu(opts);
    },
    destroy() {
      tray.destroy();
    },
  };
}
