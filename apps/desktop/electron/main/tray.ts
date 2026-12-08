import { Menu, Tray, nativeImage } from 'electron';
import type { BackendStatus } from './backend-manager.js';

export interface TrayController {
  update(opts: {
    status: BackendStatus;
    agyPath: string | null;
    codexPath: string | null;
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
  }) => {
    const statusText = opts
      ? `${opts.status.state === 'connected' ? 'Connected' : opts.status.state} · ${
          opts.status.mode === 'remote' ? 'Cloud' : 'Local'
        }`
      : 'Starting…';
    const toolsText = opts
      ? `Tools: agy ${opts.agyPath ? '✓' : '✗'} · codex ${opts.codexPath ? '✓' : '✗'}`
      : 'Scanning tools…';

    const menu = Menu.buildFromTemplate([
      { label: 'Open Paperclip Desktop', click: handlers.onShowWindow },
      { type: 'separator' },
      { label: statusText, enabled: false },
      { label: toolsText, enabled: false },
      { type: 'separator' },
      { label: 'Server Settings / Connect Supabase Cloud…', click: handlers.onOpenSettings },
      {
        label: 'Restart Local Server',
        enabled: opts?.status.mode === 'local',
        click: handlers.onRestartLocalServer,
      },
      { type: 'separator' },
      { label: 'Quit Paperclip Desktop', click: handlers.onQuit },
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
