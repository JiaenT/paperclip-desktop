import { Menu, Tray, nativeImage } from 'electron';
import type { LocalNodeStatusSnapshot } from '@opc/local-node';

export interface TrayController {
  update(status: LocalNodeStatusSnapshot): void;
  destroy(): void;
}

// 16x16 minimal monochrome template dot PNG (base64) for macOS menu bar fallback.
const TEMPLATE_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAWUlEQVR4nGNgGAWjgP6ASUlJ/P///wyk4L9//54D6Q4MDAyMDIwM/P//P4H6////Z2RgYPhPLAZyGf///38GRRNYGMhiwP///zMwMjAwMDCQov7//79oJgMAJSMf3k1wW9cAAAAASUVORK5CYII=';

export function createAppTray(handlers: {
  onShowWindow: () => void;
  onReconnectNode: () => void;
  onQuit: () => void;
}): TrayController {
  const icon = nativeImage.createFromDataURL(TEMPLATE_ICON_DATA_URL);
  icon.setTemplateImage(true);

  const tray = new Tray(icon);
  tray.setToolTip('OPC Studio — Local Mac Execution Node');
  tray.setTitle(' OPC');

  const renderMenu = (status?: LocalNodeStatusSnapshot) => {
    const connectedLabel = status?.connected ? 'Node: Online' : 'Node: Reconnecting…';
    const activeRuns = status?.activeRunIds.length ?? 0;
    const agyReady = status?.capabilities?.harnesses.antigravity.installed ? 'agy ✓' : 'agy ✗';
    const codexReady = status?.capabilities?.harnesses.codex.installed ? 'codex ✓' : 'codex ✗';

    const menu = Menu.buildFromTemplate([
      { label: 'Open OPC Studio', click: handlers.onShowWindow },
      { type: 'separator' },
      { label: `${connectedLabel} (${activeRuns} active)`, enabled: false },
      { label: `Harnesses: ${agyReady} · ${codexReady}`, enabled: false },
      { type: 'separator' },
      { label: 'Reconnect Mac Node', click: handlers.onReconnectNode },
      { type: 'separator' },
      { label: 'Quit OPC Studio', click: handlers.onQuit },
    ]);
    tray.setContextMenu(menu);
  };

  tray.on('click', handlers.onShowWindow);
  renderMenu();

  return {
    update(status) {
      const activeRuns = status.activeRunIds.length;
      tray.setTitle(activeRuns > 0 ? ` OPC (${activeRuns})` : ' OPC');
      renderMenu(status);
    },
    destroy() {
      tray.destroy();
    },
  };
}
