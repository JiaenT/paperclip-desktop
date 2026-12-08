import type {
  Agent,
  Approval,
  HarnessKind,
  NodeCapabilities,
  PairedNode,
  RunStatus,
  RunStreamChunk,
  Task,
  TaskRun,
} from './types.js';

export interface NodeHelloMessage {
  type: 'node.hello';
  nodeId: string;
  name: string;
  platform: string;
  arch: string;
  capabilities: NodeCapabilities;
  token?: string;
}

export interface NodeHeartbeatMessage {
  type: 'node.heartbeat';
  nodeId: string;
  activeRunIds: string[];
  capabilities?: NodeCapabilities;
  timestamp: string;
}

export interface NodeRunStartedMessage {
  type: 'node.run.started';
  runId: string;
  taskId: string;
  worktreePath: string | null;
  branchName: string | null;
  startedAt: string;
}

export interface NodeRunChunkMessage {
  type: 'node.run.chunk';
  chunk: RunStreamChunk;
}

export interface NodeRunCompletedMessage {
  type: 'node.run.completed';
  runId: string;
  taskId: string;
  status: Exclude<RunStatus, 'running'>;
  exitCode: number | null;
  summary: string | null;
  conversationId: string | null;
  diffSummary?: string | null;
  finishedAt: string;
}

export type NodeToCloudMessage =
  | NodeHelloMessage
  | NodeHeartbeatMessage
  | NodeRunStartedMessage
  | NodeRunChunkMessage
  | NodeRunCompletedMessage;

export interface CloudWelcomeMessage {
  type: 'cloud.welcome';
  nodeId: string;
  workspaceId: string;
  serverTime: string;
}

export interface CloudRunDispatchMessage {
  type: 'cloud.run.dispatch';
  runId: string;
  taskId: string;
  workspaceId: string;
  harness: HarnessKind;
  model: string | null;
  systemPrompt?: string;
  prompt: string;
  repoPath: string | null;
  useWorktree: boolean;
  conversationId: string | null;
}

export interface CloudRunCancelMessage {
  type: 'cloud.run.cancel';
  runId: string;
}

export type CloudToNodeMessage =
  | CloudWelcomeMessage
  | CloudRunDispatchMessage
  | CloudRunCancelMessage;

export type LiveEvent =
  | { type: 'node.updated'; node: PairedNode }
  | { type: 'agent.updated'; agent: Agent }
  | { type: 'task.updated'; task: Task }
  | { type: 'run.started'; run: TaskRun }
  | { type: 'run.chunk'; chunk: RunStreamChunk }
  | { type: 'run.updated'; run: TaskRun }
  | { type: 'approval.updated'; approval: Approval };

export function parseProtocolMessage<T extends { type: string }>(raw: string): T | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}
