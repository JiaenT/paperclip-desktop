import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import os from 'node:os';
import WebSocket from 'ws';
import {
  parseProtocolMessage,
  type CloudRunDispatchMessage,
  type CloudToNodeMessage,
  type NodeCapabilities,
  type NodeToCloudMessage,
  type RunStreamChunk,
} from '@opc/shared';
import { detectLocalEnvironment, type CustomBinaryPaths } from './env-detector.js';
import { runAntigravityTurn } from './harness-antigravity.js';
import { runCodexTurn } from './harness-codex.js';
import { LocalLogBuffer } from './local-log-buffer.js';
import { captureLoginShellEnv } from './shell-env.js';
import { captureWorktreeSummary, createTaskWorktree } from './worktree-manager.js';

export interface LocalNodeDaemonOptions {
  nodeId: string;
  nodeName?: string;
  controlPlaneWsUrl: string;
  authToken?: string;
  customPaths?: CustomBinaryPaths;
  logDir?: string;
  worktreesRoot?: string;
  heartbeatIntervalMs?: number;
}

export interface LocalNodeStatusSnapshot {
  connected: boolean;
  controlPlaneWsUrl: string;
  nodeId: string;
  nodeName: string;
  activeRunIds: string[];
  capabilities: NodeCapabilities | null;
  lastError: string | null;
}

/**
 * Outbound WebSocket Mac Execution Node daemon:
 * pairs with the Cloud Control Plane, probes local Codex & Antigravity CLIs,
 * isolates runs in Git worktrees, and buffers high-frequency run logs locally.
 */
export class LocalNodeDaemon extends EventEmitter {
  private options: LocalNodeDaemonOptions;
  private readonly logBuffer: LocalLogBuffer;
  private ws: WebSocket | null = null;
  private stopped = false;
  private connected = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private capabilities: NodeCapabilities | null = null;
  private lastError: string | null = null;
  private readonly activeRuns = new Map<string, AbortController>();

  constructor(options: LocalNodeDaemonOptions) {
    super();
    this.options = options;
    this.logBuffer = new LocalLogBuffer({ logDir: options.logDir });
  }

  getLogBuffer(): LocalLogBuffer {
    return this.logBuffer;
  }

  getStatus(): LocalNodeStatusSnapshot {
    return {
      connected: this.connected,
      controlPlaneWsUrl: this.options.controlPlaneWsUrl,
      nodeId: this.options.nodeId,
      nodeName: this.options.nodeName ?? os.hostname(),
      activeRunIds: [...this.activeRuns.keys()],
      capabilities: this.capabilities,
      lastError: this.lastError,
    };
  }

  async refreshCapabilities(): Promise<NodeCapabilities> {
    this.capabilities = await detectLocalEnvironment(this.options.customPaths);
    this.emit('status', this.getStatus());
    return this.capabilities;
  }

  async updateConnection(next: {
    controlPlaneWsUrl: string;
    authToken?: string;
    customPaths?: CustomBinaryPaths;
  }): Promise<void> {
    this.options = {
      ...this.options,
      ...next,
    };
    await this.refreshCapabilities();
    if (!this.stopped) {
      this.reconnectNow();
    }
  }

  async start(): Promise<void> {
    this.stopped = false;
    await captureLoginShellEnv();
    await this.refreshCapabilities();
    this.connect();
  }

  reconnectNow(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.reconnectAttempt = 0;
    if (!this.stopped) {
      this.connect();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const controller of this.activeRuns.values()) {
      controller.abort();
    }
    this.activeRuns.clear();
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      await new Promise<void>((resolve) => {
        socket.once('close', () => resolve());
        try {
          socket.close();
        } catch {
          resolve();
        }
        setTimeout(resolve, 400);
      });
    }
    this.connected = false;
    this.emit('status', this.getStatus());
  }

  private connect(): void {
    if (this.stopped) return;
    const headers: Record<string, string> = {};
    if (this.options.authToken) {
      headers.Authorization = `Bearer ${this.options.authToken}`;
    }

    const socket = new WebSocket(this.options.controlPlaneWsUrl, { headers });
    this.ws = socket;

    socket.on('open', async () => {
      this.connected = true;
      this.reconnectAttempt = 0;
      this.lastError = null;
      const caps = this.capabilities ?? (await this.refreshCapabilities());
      this.send({
        type: 'node.hello',
        nodeId: this.options.nodeId,
        name: this.options.nodeName ?? caps.hostname,
        platform: caps.platform,
        arch: caps.arch,
        capabilities: caps,
        token: this.options.authToken,
      });
      this.startHeartbeatLoop();
      this.emit('status', this.getStatus());
    });

    socket.on('message', (data) => {
      const msg = parseProtocolMessage<CloudToNodeMessage>(data.toString('utf8'));
      if (!msg) return;
      if (msg.type === 'cloud.run.dispatch') {
        void this.handleDispatch(msg);
      } else if (msg.type === 'cloud.run.cancel') {
        this.activeRuns.get(msg.runId)?.abort();
      }
    });

    socket.on('error', (err) => {
      this.lastError = err.message;
      this.emit('status', this.getStatus());
    });

    socket.on('close', () => {
      this.connected = false;
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      this.emit('status', this.getStatus());
      if (!this.stopped) {
        const delayMs = Math.min(15_000, 500 * 2 ** this.reconnectAttempt);
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
      }
    });
  }

  private startHeartbeatLoop(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
    }
    const intervalMs = this.options.heartbeatIntervalMs ?? 10_000;
    this.heartbeatTimer = setInterval(() => {
      this.send({
        type: 'node.heartbeat',
        nodeId: this.options.nodeId,
        activeRunIds: [...this.activeRuns.keys()],
        timestamp: new Date().toISOString(),
      });
    }, intervalMs);
  }

  private send(message: NodeToCloudMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private async handleDispatch(msg: CloudRunDispatchMessage): Promise<void> {
    const controller = new AbortController();
    this.activeRuns.set(msg.runId, controller);
    this.emit('status', this.getStatus());

    const capabilities = this.capabilities ?? (await this.refreshCapabilities());
    const harnessInfo = capabilities.harnesses[msg.harness];

    let worktreePath: string | null = null;
    let branchName: string | null = null;
    let cwd = msg.repoPath && existsSync(msg.repoPath) ? msg.repoPath : process.cwd();

    if (msg.repoPath && msg.useWorktree) {
      try {
        const wt = await createTaskWorktree(msg.repoPath, msg.taskId, this.options.worktreesRoot);
        worktreePath = wt.worktreePath;
        branchName = wt.branchName;
        cwd = wt.worktreePath;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.emitChunk({
          runId: msg.runId,
          seq: 0,
          stream: 'stderr',
          text: `Worktree setup skipped (${message}); falling back to ${cwd}`,
          timestamp: new Date().toISOString(),
        });
      }
    }

    this.send({
      type: 'node.run.started',
      runId: msg.runId,
      taskId: msg.taskId,
      worktreePath,
      branchName,
      startedAt: new Date().toISOString(),
    });

    if (!harnessInfo.installed || !harnessInfo.path) {
      const errorText = `Local harness '${msg.harness}' is not installed on ${capabilities.hostname}.`;
      this.emitChunk({
        runId: msg.runId,
        seq: 1,
        stream: 'stderr',
        text: errorText,
        timestamp: new Date().toISOString(),
      });
      this.activeRuns.delete(msg.runId);
      this.send({
        type: 'node.run.completed',
        runId: msg.runId,
        taskId: msg.taskId,
        status: 'failed',
        exitCode: 127,
        summary: errorText,
        conversationId: null,
        diffSummary: null,
        finishedAt: new Date().toISOString(),
      });
      this.emit('status', this.getStatus());
      return;
    }

    const onChunk = (chunk: RunStreamChunk) => this.emitChunk(chunk);
    const result =
      msg.harness === 'antigravity'
        ? await runAntigravityTurn(
            msg.runId,
            {
              binaryPath: harnessInfo.path,
              cwd,
              prompt: msg.prompt,
              systemPrompt: msg.systemPrompt,
              model: msg.model,
              conversationId: msg.conversationId,
            },
            onChunk,
            controller.signal,
          )
        : await runCodexTurn(
            msg.runId,
            {
              binaryPath: harnessInfo.path,
              cwd,
              prompt: msg.prompt,
              systemPrompt: msg.systemPrompt,
              model: msg.model,
            },
            onChunk,
            controller.signal,
          );

    const diffSummary = worktreePath ? await captureWorktreeSummary(worktreePath) : null;
    await this.logBuffer.flush(msg.runId);
    this.activeRuns.delete(msg.runId);

    this.send({
      type: 'node.run.completed',
      runId: msg.runId,
      taskId: msg.taskId,
      status: result.status,
      exitCode: result.exitCode,
      summary: result.summary,
      conversationId: result.conversationId,
      diffSummary,
      finishedAt: new Date().toISOString(),
    });
    this.emit('status', this.getStatus());
  }

  private emitChunk(chunk: RunStreamChunk): void {
    this.logBuffer.append(chunk);
    this.emit('chunk', chunk);
    this.send({
      type: 'node.run.chunk',
      chunk,
    });
  }
}
