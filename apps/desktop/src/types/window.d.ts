import type { LocalNodeStatusSnapshot } from '@opc/local-node';
import type { NodeCapabilities, RunStreamChunk } from '@opc/shared';
import type { BootstrapSnapshot } from '../../electron/preload/index.js';
import type { ThemeMode } from '../../electron/main/config.js';
import type { SaveSettingsPayload } from '../../electron/main/ipc.js';

export interface OpcBridge {
  getBootstrap(): Promise<BootstrapSnapshot>;
  detectEnvironment(): Promise<NodeCapabilities>;
  pickDirectory(): Promise<string | null>;
  saveSettings(payload: SaveSettingsPayload): Promise<BootstrapSnapshot>;
  setTheme(theme: ThemeMode): Promise<ThemeMode>;
  openExternal(url: string): Promise<boolean>;
  startOAuth(provider: 'github' | 'google'): Promise<string>;
  reconnectNode(): Promise<LocalNodeStatusSnapshot>;
  getRunLog(runId: string): Promise<RunStreamChunk[]>;
  onNodeStatus(listener: (status: LocalNodeStatusSnapshot) => void): () => void;
  onRunChunk(listener: (chunk: RunStreamChunk) => void): () => void;
  onAuthCallback(listener: (payload: { token: string }) => void): () => void;
}

declare global {
  interface Window {
    opc?: OpcBridge;
  }
}

export {};
