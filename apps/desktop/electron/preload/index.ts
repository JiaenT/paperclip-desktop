import { contextBridge, ipcRenderer } from 'electron';

export type DesktopLocalePreference = 'system' | 'zh-CN' | 'en';
export type DesktopResolvedLocale = 'zh-CN' | 'en';

export interface DesktopStateSnapshot {
  config: {
    mode: 'local' | 'remote';
    serverUrl: string;
    autoStartLocalServer: boolean;
    supabaseEnvPath: string;
    locale: DesktopLocalePreference;
  };
  resolvedLocale: DesktopResolvedLocale;
  backendStatus: {
    state: 'starting' | 'connected' | 'missing-runtime' | 'unreachable' | 'error';
    mode: 'local' | 'remote';
    serverUrl: string;
    managedByDesktop: boolean;
    message: string;
    logsTail: string[];
  };
  diagnostics: {
    node24: { path: string; version: string } | null;
    paperclipCli: string | null;
    agyPath: string | null;
    codexPath: string | null;
  };
}

// Mark Electron host pages so macOS hiddenInset window drag spacing activates cleanly.
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('is-electron');
});

contextBridge.exposeInMainWorld('paperclipDesktop', {
  getState: (): Promise<DesktopStateSnapshot> => ipcRenderer.invoke('desktop:get-state'),
  saveServerConfig: (payload: { mode: 'local' | 'remote'; serverUrl: string }): Promise<DesktopStateSnapshot> =>
    ipcRenderer.invoke('desktop:save-config', payload),
  setLocale: (locale: DesktopLocalePreference): Promise<DesktopStateSnapshot> =>
    ipcRenderer.invoke('desktop:set-locale', locale),
  retryConnect: (): Promise<DesktopStateSnapshot> => ipcRenderer.invoke('desktop:retry-connect'),
  openApp: (): Promise<void> => ipcRenderer.invoke('desktop:open-app'),
  openConfigDir: (): Promise<string> => ipcRenderer.invoke('desktop:open-config-dir'),
  onStatus: (listener: (state: DesktopStateSnapshot) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, state: DesktopStateSnapshot) => listener(state);
    ipcRenderer.on('desktop:status', wrapped);
    return () => ipcRenderer.removeListener('desktop:status', wrapped);
  },
});
