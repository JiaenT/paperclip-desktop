import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  parseProtocolMessage,
  type Agent,
  type CloudToNodeMessage,
  type LiveEvent,
  type NodeToCloudMessage,
  type Task,
  type TaskRun,
} from '@opc/shared';
import type { VerifyTokenFn } from './auth.js';
import type { RunLogArchiveService } from './storage.js';
import type { ControlPlaneStore } from './store.js';

interface ConnectedNode {
  nodeId: string;
  workspaceId: string;
  ownerUserId: string;
  socket: WebSocket;
}

/**
 * Manages outbound WebSocket connections from paired Mac execution nodes (/ws/node)
 * and live UI subscribers (/ws/live), bridging task dispatch and streaming chunks.
 */
export class NodeHub {
  readonly nodeWss = new WebSocketServer({ noServer: true });
  readonly liveWss = new WebSocketServer({ noServer: true });

  private readonly nodes = new Map<string, ConnectedNode>();
  private readonly liveClients = new Map<string, Set<WebSocket>>();
  private readonly runWorkspace = new Map<string, { workspaceId: string; taskId: string; agentId: string; nodeId: string }>();

  constructor(
    private readonly store: ControlPlaneStore,
    private readonly logArchive: RunLogArchiveService,
    private readonly verifyToken: VerifyTokenFn,
  ) {
    this.setupNodeSocketServer();
    this.setupLiveSocketServer();
  }

  getOnlineNodeCount(workspaceId?: string): number {
    if (!workspaceId) return this.nodes.size;
    let count = 0;
    for (const node of this.nodes.values()) {
      if (node.workspaceId === workspaceId) count += 1;
    }
    return count;
  }

  findOnlineNodeForWorkspace(workspaceId: string, preferredNodeId?: string | null): ConnectedNode | null {
    if (preferredNodeId) {
      const preferred = this.nodes.get(preferredNodeId);
      if (preferred && preferred.workspaceId === workspaceId && preferred.socket.readyState === WebSocket.OPEN) {
        return preferred;
      }
    }
    for (const node of this.nodes.values()) {
      if (node.workspaceId === workspaceId && node.socket.readyState === WebSocket.OPEN) {
        return node;
      }
    }
    return null;
  }

  broadcast(workspaceId: string, event: LiveEvent): void {
    const subscribers = this.liveClients.get(workspaceId);
    if (!subscribers) return;
    const payload = JSON.stringify(event);
    for (const client of subscribers) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  async dispatchTask(
    workspaceId: string,
    task: Task,
    agent: Agent,
    conversationId: string | null = null,
  ): Promise<TaskRun | null> {
    const connected = this.findOnlineNodeForWorkspace(workspaceId, task.assignedNodeId);
    if (!connected) return null;

    const runId = randomUUID();
    const run = await this.store.createRun(workspaceId, {
      id: runId,
      taskId: task.id,
      nodeId: connected.nodeId,
      harness: agent.harness,
    });

    this.runWorkspace.set(run.id, {
      workspaceId,
      taskId: task.id,
      agentId: agent.id,
      nodeId: connected.nodeId,
    });

    const updatedTask = await this.store.updateTask(workspaceId, task.id, {
      status: 'running',
      assignedNodeId: connected.nodeId,
      latestRunId: run.id,
    });
    const updatedAgent = await this.store.updateAgent(workspaceId, agent.id, { status: 'running' });
    const busyNode = await this.store.setNodeStatus(connected.nodeId, 'busy');

    if (busyNode) this.broadcast(workspaceId, { type: 'node.updated', node: busyNode });
    if (updatedAgent) this.broadcast(workspaceId, { type: 'agent.updated', agent: updatedAgent });
    if (updatedTask) this.broadcast(workspaceId, { type: 'task.updated', task: updatedTask });
    this.broadcast(workspaceId, { type: 'run.started', run });

    const dispatchMsg: CloudToNodeMessage = {
      type: 'cloud.run.dispatch',
      runId: run.id,
      taskId: task.id,
      workspaceId,
      harness: agent.harness,
      model: agent.model,
      systemPrompt: agent.systemPrompt,
      prompt: task.prompt,
      repoPath: task.repoPath ?? agent.defaultRepoPath,
      useWorktree: task.useWorktree,
      conversationId,
    };
    connected.socket.send(JSON.stringify(dispatchMsg));
    return run;
  }

  cancelRun(runId: string): boolean {
    const meta = this.runWorkspace.get(runId);
    if (!meta) return false;
    const node = this.nodes.get(meta.nodeId);
    if (!node || node.socket.readyState !== WebSocket.OPEN) return false;
    const msg: CloudToNodeMessage = {
      type: 'cloud.run.cancel',
      runId,
    };
    node.socket.send(JSON.stringify(msg));
    return true;
  }

  async handleUpgrade(req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/ws/node' && url.pathname !== '/ws/live') {
      return false;
    }
    const token = req.headers.authorization ?? url.searchParams.get('token');
    const actor = await this.verifyToken(token);
    if (!actor) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return true;
    }

    const workspace = await this.store.ensureUserWorkspace(actor.userId);
    if (url.pathname === '/ws/node') {
      this.nodeWss.handleUpgrade(req, socket, head, (ws) => {
        this.nodeWss.emit('connection', ws, req, { workspaceId: workspace.id, userId: actor.userId });
      });
    } else {
      this.liveWss.handleUpgrade(req, socket, head, (ws) => {
        this.liveWss.emit('connection', ws, req, { workspaceId: workspace.id, userId: actor.userId });
      });
    }
    return true;
  }

  private setupLiveSocketServer(): void {
    this.liveWss.on(
      'connection',
      (ws: WebSocket, _req: IncomingMessage, ctx: { workspaceId: string }) => {
        let set = this.liveClients.get(ctx.workspaceId);
        if (!set) {
          set = new Set();
          this.liveClients.set(ctx.workspaceId, set);
        }
        set.add(ws);
        ws.on('close', () => {
          set?.delete(ws);
          if (set && set.size === 0) {
            this.liveClients.delete(ctx.workspaceId);
          }
        });
      },
    );
  }

  private setupNodeSocketServer(): void {
    this.nodeWss.on(
      'connection',
      (ws: WebSocket, _req: IncomingMessage, ctx: { workspaceId: string; userId: string }) => {
        let registeredNodeId: string | null = null;

        ws.on('message', async (raw) => {
          const msg = parseProtocolMessage<NodeToCloudMessage>(raw.toString('utf8'));
          if (!msg) return;

          if (msg.type === 'node.hello') {
            registeredNodeId = msg.nodeId;
            this.nodes.set(msg.nodeId, {
              nodeId: msg.nodeId,
              workspaceId: ctx.workspaceId,
              ownerUserId: ctx.userId,
              socket: ws,
            });
            const node = await this.store.upsertNode({
              id: msg.nodeId,
              workspaceId: ctx.workspaceId,
              ownerUserId: ctx.userId,
              name: msg.name,
              platform: msg.platform,
              arch: msg.arch,
              status: 'online',
              capabilities: msg.capabilities,
            });
            this.broadcast(ctx.workspaceId, { type: 'node.updated', node });
            const welcome: CloudToNodeMessage = {
              type: 'cloud.welcome',
              nodeId: msg.nodeId,
              workspaceId: ctx.workspaceId,
              serverTime: new Date().toISOString(),
            };
            ws.send(JSON.stringify(welcome));
            return;
          }

          if (msg.type === 'node.heartbeat' && registeredNodeId) {
            const node = await this.store.setNodeStatus(
              registeredNodeId,
              msg.activeRunIds.length > 0 ? 'busy' : 'online',
            );
            if (node) {
              this.broadcast(ctx.workspaceId, { type: 'node.updated', node });
            }
            return;
          }

          if (msg.type === 'node.run.started') {
            const updatedRun = await this.store.updateRun(ctx.workspaceId, msg.runId, {
              worktreePath: msg.worktreePath,
              branchName: msg.branchName,
            });
            if (updatedRun) {
              this.broadcast(ctx.workspaceId, { type: 'run.updated', run: updatedRun });
            }
            return;
          }

          if (msg.type === 'node.run.chunk') {
            this.logArchive.appendLiveChunk(msg.chunk);
            this.broadcast(ctx.workspaceId, { type: 'run.chunk', chunk: msg.chunk });
            return;
          }

          if (msg.type === 'node.run.completed') {
            const meta = this.runWorkspace.get(msg.runId);
            this.runWorkspace.delete(msg.runId);
            const logObjectKey = await this.logArchive
              .archiveRunLogs(ctx.workspaceId, msg.runId)
              .catch(() => null);

            const updatedRun = await this.store.updateRun(ctx.workspaceId, msg.runId, {
              status: msg.status,
              exitCode: msg.exitCode,
              summary: msg.summary,
              conversationId: msg.conversationId,
              diffSummary: msg.diffSummary ?? null,
              logObjectKey,
              finishedAt: msg.finishedAt,
            });
            const updatedTask = await this.store.updateTask(ctx.workspaceId, msg.taskId, {
              status: msg.status,
              latestRunId: msg.runId,
            });
            if (meta?.agentId) {
              const updatedAgent = await this.store.updateAgent(ctx.workspaceId, meta.agentId, {
                status: 'idle',
              });
              if (updatedAgent) {
                this.broadcast(ctx.workspaceId, { type: 'agent.updated', agent: updatedAgent });
              }
            }
            if (registeredNodeId) {
              const node = await this.store.setNodeStatus(registeredNodeId, 'online');
              if (node) {
                this.broadcast(ctx.workspaceId, { type: 'node.updated', node });
              }
            }
            if (updatedTask) {
              this.broadcast(ctx.workspaceId, { type: 'task.updated', task: updatedTask });
            }
            if (updatedRun) {
              this.broadcast(ctx.workspaceId, { type: 'run.updated', run: updatedRun });
            }
          }
        });

        ws.on('close', async () => {
          if (!registeredNodeId) return;
          const active = this.nodes.get(registeredNodeId);
          if (active?.socket === ws) {
            this.nodes.delete(registeredNodeId);
            const node = await this.store.setNodeStatus(registeredNodeId, 'offline');
            if (node) {
              this.broadcast(ctx.workspaceId, { type: 'node.updated', node });
            }
          }
        });
      },
    );
  }

  async close(): Promise<void> {
    for (const node of this.nodes.values()) {
      node.socket.close();
    }
    this.nodes.clear();
    for (const set of this.liveClients.values()) {
      for (const client of set) client.close();
    }
    this.liveClients.clear();
    await Promise.all([
      new Promise<void>((resolve) => this.nodeWss.close(() => resolve())),
      new Promise<void>((resolve) => this.liveWss.close(() => resolve())),
    ]);
  }
}
