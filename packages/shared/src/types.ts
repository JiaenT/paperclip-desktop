export const SUPPORTED_HARNESSES = ['codex', 'antigravity'] as const;
export type HarnessKind = (typeof SUPPORTED_HARNESSES)[number];

export type ExecutionPolicy = 'per_turn';

export type NodeStatus = 'online' | 'offline' | 'busy';

export type TaskStatus =
  | 'queued'
  | 'awaiting_approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface ToolDetection {
  installed: boolean;
  path: string | null;
  version: string | null;
  error?: string;
}

export interface HarnessDetection extends ToolDetection {
  harness: HarnessKind;
  authConfigured: boolean;
  authHint?: string;
}

export interface NodeCapabilities {
  hostname: string;
  platform: string;
  arch: string;
  osRelease: string;
  nodeVersion: string;
  git: ToolDetection;
  harnesses: Record<HarnessKind, HarnessDetection>;
  detectedAt: string;
}

export interface Workspace {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface PairedNode {
  id: string;
  workspaceId: string;
  ownerUserId: string;
  name: string;
  platform: string;
  arch: string;
  status: NodeStatus;
  capabilities: NodeCapabilities;
  lastSeenAt: string;
  createdAt: string;
}

export interface Agent {
  id: string;
  workspaceId: string;
  name: string;
  role: string;
  harness: HarnessKind;
  model: string | null;
  executionPolicy: ExecutionPolicy;
  systemPrompt: string;
  defaultRepoPath: string | null;
  status: 'idle' | 'running' | 'paused' | 'error';
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  workspaceId: string;
  agentId: string;
  assignedNodeId: string | null;
  title: string;
  prompt: string;
  repoPath: string | null;
  useWorktree: boolean;
  requiresApproval: boolean;
  status: TaskStatus;
  latestRunId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRun {
  id: string;
  taskId: string;
  workspaceId: string;
  nodeId: string | null;
  harness: HarnessKind;
  worktreePath: string | null;
  branchName: string | null;
  conversationId: string | null;
  status: RunStatus;
  exitCode: number | null;
  summary: string | null;
  diffSummary?: string | null;
  logObjectKey: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface Approval {
  id: string;
  workspaceId: string;
  taskId: string;
  title: string;
  description: string;
  actionType: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface Artifact {
  id: string;
  workspaceId: string;
  runId: string;
  name: string;
  mimeType: string | null;
  sizeBytes: number | null;
  storageKey: string;
  createdAt: string;
}

export type StreamChannel = 'stdout' | 'stderr' | 'event';

export interface RunStreamChunk {
  runId: string;
  seq: number;
  stream: StreamChannel;
  text: string;
  parsedEvent?: Record<string, unknown>;
  timestamp: string;
}
