import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import treeKill from 'tree-kill';
import { parseEnvFile, type DesktopConfig } from './config.js';
import {
  findNode24PlusBinary,
  findPaperclipCliBinary,
} from './shell-env.js';

export type BackendState =
  | 'starting'
  | 'connected'
  | 'missing-runtime'
  | 'unreachable'
  | 'error';

export interface BackendStatus {
  state: BackendState;
  mode: DesktopConfig['mode'];
  serverUrl: string;
  managedByDesktop: boolean;
  message: string;
  logsTail: string[];
}

export function resolvePaperclipSpawnArgs(env: NodeJS.ProcessEnv): string[] {
  const explicitConfig = env.PAPERCLIP_CONFIG?.trim();
  const homeDir = env.PAPERCLIP_HOME?.trim() || path.join(os.homedir(), '.paperclip');
  const instanceId = env.PAPERCLIP_INSTANCE_ID?.trim() || 'default';
  const configPath =
    explicitConfig && explicitConfig.length > 0
      ? explicitConfig
      : path.join(homeDir, 'instances', instanceId, 'config.json');

  return existsSync(configPath)
    ? ['run']
    : ['onboard', '--yes', '--no-install-service', '--run'];
}

export class PaperclipBackendManager {
  private child: ChildProcess | null = null;
  private logsTail: string[] = [];
  private status: BackendStatus;

  constructor(initialConfig: DesktopConfig) {
    this.status = {
      state: 'starting',
      mode: initialConfig.mode,
      serverUrl: initialConfig.serverUrl,
      managedByDesktop: false,
      message: 'Checking Paperclip server connection…',
      logsTail: [],
    };
  }

  getStatus(): BackendStatus {
    return {
      ...this.status,
      logsTail: [...this.logsTail],
    };
  }

  private pushLog(line: string): void {
    const trimmed = line.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').trim();
    if (!trimmed) return;
    this.logsTail.push(trimmed);
    if (this.logsTail.length > 40) {
      this.logsTail = this.logsTail.slice(-40);
    }
  }

  async probeHealth(serverUrl: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const target = `${serverUrl.replace(/\/+$/, '')}/api/health`;
      const res = await fetch(target, { signal: AbortSignal.timeout(1_800) });
      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status}` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async ensureRunning(
    config: DesktopConfig,
    shellEnv: NodeJS.ProcessEnv,
  ): Promise<BackendStatus> {
    this.status = {
      state: 'starting',
      mode: config.mode,
      serverUrl: config.serverUrl,
      managedByDesktop: this.child !== null,
      message: `Connecting to Paperclip Server at ${config.serverUrl}…`,
      logsTail: [...this.logsTail],
    };

    const initialProbe = await this.probeHealth(config.serverUrl);
    if (initialProbe.ok) {
      this.status = {
        state: 'connected',
        mode: config.mode,
        serverUrl: config.serverUrl,
        managedByDesktop: this.child !== null,
        message: 'Connected to Paperclip Server',
        logsTail: [...this.logsTail],
      };
      return this.getStatus();
    }

    if (config.mode === 'remote' || !config.autoStartLocalServer) {
      this.status = {
        state: 'unreachable',
        mode: config.mode,
        serverUrl: config.serverUrl,
        managedByDesktop: false,
        message: `Paperclip Server at ${config.serverUrl} is unreachable (${initialProbe.error ?? 'offline'}).`,
        logsTail: [...this.logsTail],
      };
      return this.getStatus();
    }

    const [node24, paperclipBin] = await Promise.all([
      findNode24PlusBinary(shellEnv),
      Promise.resolve(findPaperclipCliBinary(shellEnv)),
    ]);

    if (!node24 || !paperclipBin) {
      const missing: string[] = [];
      if (!node24) missing.push('Node >= 24.11.0 (e.g. `brew install node`)');
      if (!paperclipBin) missing.push('`paperclipai` CLI (`npm install -g paperclipai`)');
      this.status = {
        state: 'missing-runtime',
        mode: config.mode,
        serverUrl: config.serverUrl,
        managedByDesktop: false,
        message: `Local server runtime missing: ${missing.join(' & ')}. Install locally or switch to a Remote Cloud Paperclip Server.`,
        logsTail: [...this.logsTail],
      };
      return this.getStatus();
    }

    const parsedUrl = new URL(config.serverUrl);
    const port = parsedUrl.port || '3100';
    const host = parsedUrl.hostname || '127.0.0.1';
    const supabaseOverrides = parseEnvFile(config.supabaseEnvPath);

    await this.stop();
    this.logsTail = [];

    const spawnEnv: NodeJS.ProcessEnv = {
      ...shellEnv,
      ...supabaseOverrides,
      HOST: host,
      PORT: port,
    };

    const child = spawn(node24.path, [paperclipBin, ...resolvePaperclipSpawnArgs(spawnEnv)], {
      env: spawnEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;

    let exitError: string | null = null;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) this.pushLog(line);
    });
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      for (const line of chunk.split(/\r?\n/)) this.pushLog(line);
    });
    child.once('exit', (code, signal) => {
      if (this.child === child) {
        this.child = null;
      }
      if (code !== 0) {
        exitError = `paperclipai exited (${code ?? signal ?? 'unknown'})`;
      }
    });

    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      if (exitError) {
        this.status = {
          state: 'error',
          mode: config.mode,
          serverUrl: config.serverUrl,
          managedByDesktop: false,
          message: exitError,
          logsTail: [...this.logsTail],
        };
        return this.getStatus();
      }
      const probe = await this.probeHealth(config.serverUrl);
      if (probe.ok) {
        this.status = {
          state: 'connected',
          mode: config.mode,
          serverUrl: config.serverUrl,
          managedByDesktop: true,
          message: 'Local Paperclip Server is running',
          logsTail: [...this.logsTail],
        };
        return this.getStatus();
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    this.status = {
      state: 'error',
      mode: config.mode,
      serverUrl: config.serverUrl,
      managedByDesktop: this.child !== null,
      message: 'Timed out waiting for local Paperclip Server /api/health',
      logsTail: [...this.logsTail],
    };
    return this.getStatus();
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (!child || !child.pid) return;
    this.child = null;
    const pid = child.pid;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        treeKill(pid, 'SIGKILL', () => resolve());
      }, 2_000);
      treeKill(pid, 'SIGTERM', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}
