import { contextBridge, ipcRenderer } from 'electron';
import type { LocalNodeStatusSnapshot } from '@opc/local-node';
import type { NodeCapabilities, RunStreamChunk } from '@opc/shared';
import type { DesktopPublicConfig, ThemeMode } from '../main/config.js';
import type { SaveSettingsPayload } from '../main/ipc.js';

export interface BootstrapSnapshot {
  config: DesktopPublicConfig;
  authToken: string | null;
  nodeStatus: LocalNodeStatusSnapshot;
}

contextBridge.exposeInMainWorld('opc', {
  getBootstrap: (): Promise<BootstrapSnapshot> => ipcRenderer.invoke('opc:get-bootstrap'),
  detectEnvironment: (): Promise<NodeCapabilities> => ipcRenderer.invoke('opc:detect-env'),
  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke('opc:pick-directory'),
  saveSettings: (payload: SaveSettingsPayload): Promise<BootstrapSnapshot> =>
    ipcRenderer.invoke('opc:save-settings', payload),
  setTheme: (theme: ThemeMode): Promise<ThemeMode> => ipcRenderer.invoke('opc:set-theme', theme),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('opc:open-external', url),
  startOAuth: (provider: 'github' | 'google'): Promise<string> =>
    ipcRenderer.invoke('opc:start-oauth', provider),
  reconnectNode: (): Promise<LocalNodeStatusSnapshot> => ipcRenderer.invoke('opc:node-reconnect'),
  getRunLog: (runId: string): Promise<RunStreamChunk[]> =>
    ipcRenderer.invoke('opc:get-run-log', runId),

  onNodeStatus: (listener: (status: LocalNodeStatusSnapshot) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, status: LocalNodeStatusSnapshot) =>
      listener(status);
    ipcRenderer.on('opc:node-status', wrapped);
    return () => ipcRenderer.removeListener('opc:node-status', wrapped);
  },

  onRunChunk: (listener: (chunk: RunStreamChunk) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, chunk: RunStreamChunk) => listener(chunk);
    ipcRenderer.on('opc:run-chunk', wrapped);
    return () => ipcRenderer.removeListener('opc:run-chunk', wrapped);
  },

  onAuthCallback: (listener: (payload: { token: string }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: { token: string }) =>
      listener(payload);
    ipcRenderer.on('opc:auth-callback', wrapped);
    return () => ipcRenderer.removeListener('opc:auth-callback', wrapped);
  },
});
