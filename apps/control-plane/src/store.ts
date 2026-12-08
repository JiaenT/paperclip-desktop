import { randomUUID } from 'node:crypto';
import postgres, { type Sql } from 'postgres';
import type {
  Agent,
  Approval,
  ApprovalStatus,
  Artifact,
  HarnessKind,
  NodeCapabilities,
  NodeStatus,
  PairedNode,
  RunStatus,
  Task,
  TaskRun,
  TaskStatus,
  Workspace,
} from '@opc/shared';
import { LOCAL_DEV_USER_ID } from './auth.js';
import type { ControlPlaneConfig } from './config.js';

export interface CreateAgentInput {
  name: string;
  role: string;
  harness: HarnessKind;
  model: string | null;
  systemPrompt: string;
  defaultRepoPath: string | null;
}

export interface UpdateAgentInput {
  name?: string;
  role?: string;
  harness?: HarnessKind;
  model?: string | null;
  systemPrompt?: string;
  defaultRepoPath?: string | null;
  status?: Agent['status'];
}

export interface CreateTaskInput {
  agentId: string;
  assignedNodeId: string | null;
  title: string;
  prompt: string;
  repoPath: string | null;
  useWorktree: boolean;
  requiresApproval: boolean;
  status: TaskStatus;
}

export interface CreateApprovalInput {
  taskId: string;
  title: string;
  description: string;
  actionType: string;
  payload: Record<string, unknown>;
}

export interface CreateRunInput {
  id?: string;
  taskId: string;
  nodeId: string | null;
  harness: HarnessKind;
}

export interface UpdateRunInput {
  status?: RunStatus;
  worktreePath?: string | null;
  branchName?: string | null;
  conversationId?: string | null;
  exitCode?: number | null;
  summary?: string | null;
  diffSummary?: string | null;
  logObjectKey?: string | null;
  finishedAt?: string | null;
}

export interface ControlPlaneStore {
  close(): Promise<void>;
  ensureUserWorkspace(userId: string): Promise<Workspace>;
  listNodes(workspaceId: string): Promise<PairedNode[]>;
  upsertNode(input: {
    id: string;
    workspaceId: string;
    ownerUserId: string;
    name: string;
    platform: string;
    arch: string;
    status: NodeStatus;
    capabilities: NodeCapabilities;
  }): Promise<PairedNode>;
  setNodeStatus(nodeId: string, status: NodeStatus): Promise<PairedNode | null>;

  listAgents(workspaceId: string): Promise<Agent[]>;
  getAgent(workspaceId: string, agentId: string): Promise<Agent | null>;
  createAgent(workspaceId: string, input: CreateAgentInput): Promise<Agent>;
  updateAgent(workspaceId: string, agentId: string, patch: UpdateAgentInput): Promise<Agent | null>;
  deleteAgent(workspaceId: string, agentId: string): Promise<boolean>;

  listTasks(workspaceId: string): Promise<Task[]>;
  getTask(workspaceId: string, taskId: string): Promise<Task | null>;
  createTask(workspaceId: string, input: CreateTaskInput): Promise<Task>;
  updateTask(
    workspaceId: string,
    taskId: string,
    patch: Partial<Pick<Task, 'status' | 'assignedNodeId' | 'latestRunId'>>,
  ): Promise<Task | null>;

  listRuns(workspaceId: string, taskId?: string): Promise<TaskRun[]>;
  getRun(workspaceId: string, runId: string): Promise<TaskRun | null>;
  createRun(workspaceId: string, input: CreateRunInput): Promise<TaskRun>;
  updateRun(workspaceId: string, runId: string, patch: UpdateRunInput): Promise<TaskRun | null>;

  listApprovals(workspaceId: string): Promise<Approval[]>;
  getApproval(workspaceId: string, approvalId: string): Promise<Approval | null>;
  createApproval(workspaceId: string, input: CreateApprovalInput): Promise<Approval>;
  decideApproval(
    workspaceId: string,
    approvalId: string,
    decision: Exclude<ApprovalStatus, 'pending'>,
    decidedBy: string,
  ): Promise<Approval | null>;

  listArtifacts(workspaceId: string, runId: string): Promise<Artifact[]>;
}

export class MemoryStore implements ControlPlaneStore {
  private readonly workspaces = new Map<string, Workspace>();
  private readonly nodes = new Map<string, PairedNode>();
  private readonly agents = new Map<string, Agent>();
  private readonly tasks = new Map<string, Task>();
  private readonly runs = new Map<string, TaskRun>();
  private readonly approvals = new Map<string, Approval>();
  private readonly artifacts = new Map<string, Artifact>();

  constructor(seedDemoData = true) {
    if (seedDemoData) {
      this.seedStarterWorkspace(LOCAL_DEV_USER_ID);
    }
  }

  private seedStarterWorkspace(ownerUserId: string): Workspace {
    const now = new Date().toISOString();
    const workspaceId = '00000000-0000-4000-8000-000000000101';
    const workspace: Workspace = {
      id: workspaceId,
      ownerUserId,
      name: 'OPC Personal Studio',
      slug: `opc-${ownerUserId.slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.workspaces.set(workspace.id, workspace);

    const antigravityAgent: Agent = {
      id: '00000000-0000-4000-8000-000000000201',
      workspaceId,
      name: 'Antigravity Engineer',
      role: 'Lead Architect & Reviewer',
      harness: 'antigravity',
      model: null,
      executionPolicy: 'per_turn',
      systemPrompt: 'Work cleanly inside an isolated git worktree and report verified diffs.',
      defaultRepoPath: null,
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    };
    const codexAgent: Agent = {
      id: '00000000-0000-4000-8000-000000000202',
      workspaceId,
      name: 'Codex Builder',
      role: 'Fast Implementation Specialist',
      harness: 'codex',
      model: null,
      executionPolicy: 'per_turn',
      systemPrompt: 'Implement targeted code changes and run tests before concluding.',
      defaultRepoPath: null,
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    };
    this.agents.set(antigravityAgent.id, antigravityAgent);
    this.agents.set(codexAgent.id, codexAgent);

    const sampleTask: Task = {
      id: '00000000-0000-4000-8000-000000000301',
      workspaceId,
      agentId: antigravityAgent.id,
      assignedNodeId: null,
      title: 'Audit repository health & summarize dependencies',
      prompt: 'Inspect the repository structure and summarize key risks without modifying tracked files.',
      repoPath: null,
      useWorktree: false,
      requiresApproval: true,
      status: 'awaiting_approval',
      latestRunId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(sampleTask.id, sampleTask);

    const sampleApproval: Approval = {
      id: '00000000-0000-4000-8000-000000000401',
      workspaceId,
      taskId: sampleTask.id,
      title: 'Approve local Mac execution for Antigravity Engineer',
      description: 'Slide to confirm dispatching this queued task to your paired Mac node.',
      actionType: 'execute_task',
      payload: {
        harness: 'antigravity',
        useWorktree: false,
      },
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      createdAt: now,
    };
    this.approvals.set(sampleApproval.id, sampleApproval);

    return workspace;
  }

  async close(): Promise<void> {}

  async ensureUserWorkspace(userId: string): Promise<Workspace> {
    for (const ws of this.workspaces.values()) {
      if (ws.ownerUserId === userId) return ws;
    }
    return this.seedStarterWorkspace(userId);
  }

  async listNodes(workspaceId: string): Promise<PairedNode[]> {
    return [...this.nodes.values()].filter((n) => n.workspaceId === workspaceId);
  }

  async upsertNode(input: {
    id: string;
    workspaceId: string;
    ownerUserId: string;
    name: string;
    platform: string;
    arch: string;
    status: NodeStatus;
    capabilities: NodeCapabilities;
  }): Promise<PairedNode> {
    const now = new Date().toISOString();
    const existing = this.nodes.get(input.id);
    const node: PairedNode = {
      id: input.id,
      workspaceId: input.workspaceId,
      ownerUserId: input.ownerUserId,
      name: input.name,
      platform: input.platform,
      arch: input.arch,
      status: input.status,
      capabilities: input.capabilities,
      lastSeenAt: now,
      createdAt: existing?.createdAt ?? now,
    };
    this.nodes.set(node.id, node);
    return node;
  }

  async setNodeStatus(nodeId: string, status: NodeStatus): Promise<PairedNode | null> {
    const existing = this.nodes.get(nodeId);
    if (!existing) return null;
    const updated: PairedNode = {
      ...existing,
      status,
      lastSeenAt: new Date().toISOString(),
    };
    this.nodes.set(nodeId, updated);
    return updated;
  }

  async listAgents(workspaceId: string): Promise<Agent[]> {
    return [...this.agents.values()]
      .filter((a) => a.workspaceId === workspaceId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getAgent(workspaceId: string, agentId: string): Promise<Agent | null> {
    const agent = this.agents.get(agentId);
    return agent && agent.workspaceId === workspaceId ? agent : null;
  }

  async createAgent(workspaceId: string, input: CreateAgentInput): Promise<Agent> {
    const now = new Date().toISOString();
    const agent: Agent = {
      id: randomUUID(),
      workspaceId,
      name: input.name,
      role: input.role,
      harness: input.harness,
      model: input.model,
      executionPolicy: 'per_turn',
      systemPrompt: input.systemPrompt,
      defaultRepoPath: input.defaultRepoPath,
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    };
    this.agents.set(agent.id, agent);
    return agent;
  }

  async updateAgent(
    workspaceId: string,
    agentId: string,
    patch: UpdateAgentInput,
  ): Promise<Agent | null> {
    const existing = await this.getAgent(workspaceId, agentId);
    if (!existing) return null;
    const updated: Agent = {
      ...existing,
      ...patch,
      executionPolicy: 'per_turn',
      updatedAt: new Date().toISOString(),
    };
    this.agents.set(agentId, updated);
    return updated;
  }

  async deleteAgent(workspaceId: string, agentId: string): Promise<boolean> {
    const existing = await this.getAgent(workspaceId, agentId);
    if (!existing) return false;
    this.agents.delete(agentId);
    return true;
  }

  async listTasks(workspaceId: string): Promise<Task[]> {
    return [...this.tasks.values()]
      .filter((t) => t.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getTask(workspaceId: string, taskId: string): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    return task && task.workspaceId === workspaceId ? task : null;
  }

  async createTask(workspaceId: string, input: CreateTaskInput): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      id: randomUUID(),
      workspaceId,
      agentId: input.agentId,
      assignedNodeId: input.assignedNodeId,
      title: input.title,
      prompt: input.prompt,
      repoPath: input.repoPath,
      useWorktree: input.useWorktree,
      requiresApproval: input.requiresApproval,
      status: input.status,
      latestRunId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    return task;
  }

  async updateTask(
    workspaceId: string,
    taskId: string,
    patch: Partial<Pick<Task, 'status' | 'assignedNodeId' | 'latestRunId'>>,
  ): Promise<Task | null> {
    const existing = await this.getTask(workspaceId, taskId);
    if (!existing) return null;
    const updated: Task = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.tasks.set(taskId, updated);
    return updated;
  }

  async listRuns(workspaceId: string, taskId?: string): Promise<TaskRun[]> {
    return [...this.runs.values()]
      .filter((r) => r.workspaceId === workspaceId && (!taskId || r.taskId === taskId))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  async getRun(workspaceId: string, runId: string): Promise<TaskRun | null> {
    const run = this.runs.get(runId);
    return run && run.workspaceId === workspaceId ? run : null;
  }

  async createRun(workspaceId: string, input: CreateRunInput): Promise<TaskRun> {
    const run: TaskRun = {
      id: input.id ?? randomUUID(),
      taskId: input.taskId,
      workspaceId,
      nodeId: input.nodeId,
      harness: input.harness,
      worktreePath: null,
      branchName: null,
      conversationId: null,
      status: 'running',
      exitCode: null,
      summary: null,
      diffSummary: null,
      logObjectKey: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    this.runs.set(run.id, run);
    return run;
  }

  async updateRun(
    workspaceId: string,
    runId: string,
    patch: UpdateRunInput,
  ): Promise<TaskRun | null> {
    const existing = await this.getRun(workspaceId, runId);
    if (!existing) return null;
    const updated: TaskRun = {
      ...existing,
      ...patch,
    };
    this.runs.set(runId, updated);
    return updated;
  }

  async listApprovals(workspaceId: string): Promise<Approval[]> {
    return [...this.approvals.values()]
      .filter((a) => a.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getApproval(workspaceId: string, approvalId: string): Promise<Approval | null> {
    const approval = this.approvals.get(approvalId);
    return approval && approval.workspaceId === workspaceId ? approval : null;
  }

  async createApproval(workspaceId: string, input: CreateApprovalInput): Promise<Approval> {
    const approval: Approval = {
      id: randomUUID(),
      workspaceId,
      taskId: input.taskId,
      title: input.title,
      description: input.description,
      actionType: input.actionType,
      payload: input.payload,
      status: 'pending',
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.approvals.set(approval.id, approval);
    return approval;
  }

  async decideApproval(
    workspaceId: string,
    approvalId: string,
    decision: Exclude<ApprovalStatus, 'pending'>,
    decidedBy: string,
  ): Promise<Approval | null> {
    const existing = await this.getApproval(workspaceId, approvalId);
    if (!existing) return null;
    const updated: Approval = {
      ...existing,
      status: decision,
      decidedBy,
      decidedAt: new Date().toISOString(),
    };
    this.approvals.set(approvalId, updated);
    return updated;
  }

  async listArtifacts(workspaceId: string, runId: string): Promise<Artifact[]> {
    return [...this.artifacts.values()].filter(
      (a) => a.workspaceId === workspaceId && a.runId === runId,
    );
  }
}

function iso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : String(value);
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapWorkspace(row: Record<string, unknown>): Workspace {
  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    slug: String(row.slug),
    createdAt: iso(row.created_at as Date | string),
    updatedAt: iso(row.updated_at as Date | string),
  };
}

function mapNode(row: Record<string, unknown>): PairedNode {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    platform: String(row.platform),
    arch: String(row.arch),
    status: row.status as NodeStatus,
    capabilities: (row.capabilities ?? {}) as NodeCapabilities,
    lastSeenAt: iso(row.last_seen_at as Date | string),
    createdAt: iso(row.created_at as Date | string),
  };
}

function mapAgent(row: Record<string, unknown>): Agent {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    name: String(row.name),
    role: String(row.role),
    harness: row.harness as HarnessKind,
    model: row.model ? String(row.model) : null,
    executionPolicy: 'per_turn',
    systemPrompt: String(row.system_prompt ?? ''),
    defaultRepoPath: row.default_repo_path ? String(row.default_repo_path) : null,
    status: row.status as Agent['status'],
    createdAt: iso(row.created_at as Date | string),
    updatedAt: iso(row.updated_at as Date | string),
  };
}

function mapTask(row: Record<string, unknown>, latestRunId?: string | null): Task {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    agentId: String(row.agent_id),
    assignedNodeId: row.assigned_node_id ? String(row.assigned_node_id) : null,
    title: String(row.title),
    prompt: String(row.prompt),
    repoPath: row.repo_path ? String(row.repo_path) : null,
    useWorktree: Boolean(row.use_worktree),
    requiresApproval: Boolean(row.requires_approval),
    status: row.status as TaskStatus,
    latestRunId: latestRunId ?? null,
    createdAt: iso(row.created_at as Date | string),
    updatedAt: iso(row.updated_at as Date | string),
  };
}

function mapRun(row: Record<string, unknown>): TaskRun {
  return {
    id: String(row.id),
    taskId: String(row.task_id),
    workspaceId: String(row.workspace_id),
    nodeId: row.node_id ? String(row.node_id) : null,
    harness: row.harness as HarnessKind,
    worktreePath: row.worktree_path ? String(row.worktree_path) : null,
    branchName: row.branch_name ? String(row.branch_name) : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    status: row.status as RunStatus,
    exitCode: typeof row.exit_code === 'number' ? row.exit_code : null,
    summary: row.summary ? String(row.summary) : null,
    logObjectKey: row.log_object_key ? String(row.log_object_key) : null,
    startedAt: iso(row.started_at as Date | string),
    finishedAt: isoOrNull(row.finished_at as Date | string),
  };
}

function mapApproval(row: Record<string, unknown>): Approval {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    taskId: String(row.task_id),
    title: String(row.title),
    description: String(row.description ?? ''),
    actionType: String(row.action_type),
    payload: (row.payload ?? {}) as Record<string, unknown>,
    status: row.status as ApprovalStatus,
    decidedBy: row.decided_by ? String(row.decided_by) : null,
    decidedAt: isoOrNull(row.decided_at as Date | string),
    createdAt: iso(row.created_at as Date | string),
  };
}

function mapArtifact(row: Record<string, unknown>): Artifact {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    runId: String(row.run_id),
    name: String(row.name),
    mimeType: row.mime_type ? String(row.mime_type) : null,
    sizeBytes: typeof row.size_bytes === 'number' ? row.size_bytes : null,
    storageKey: String(row.storage_key),
    createdAt: iso(row.created_at as Date | string),
  };
}

export class PostgresStore implements ControlPlaneStore {
  private readonly sql: Sql;

  constructor(databaseUrl: string, prepare = false) {
    this.sql = postgres(databaseUrl, {
      prepare,
      max: 10,
      idle_timeout: 20,
      connect_timeout: 15,
    });
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 });
  }

  async ensureUserWorkspace(userId: string): Promise<Workspace> {
    const existing = await this.sql`
      select * from public.opc_workspaces where owner_user_id = ${userId} order by created_at asc limit 1
    `;
    if (existing[0]) {
      return mapWorkspace(existing[0]);
    }
    const slug = `opc-${userId.slice(0, 8)}-${randomUUID().slice(0, 4)}`;
    const inserted = await this.sql`
      insert into public.opc_workspaces (owner_user_id, name, slug)
      values (${userId}, 'OPC Personal Studio', ${slug})
      returning *
    `;
    const workspace = mapWorkspace(inserted[0]);
    await this.sql`
      insert into public.opc_agents (workspace_id, name, role, harness, execution_policy, system_prompt)
      values
        (${workspace.id}, 'Antigravity Engineer', 'Lead Architect & Reviewer', 'antigravity', 'per_turn', 'Work cleanly inside an isolated git worktree and report verified diffs.'),
        (${workspace.id}, 'Codex Builder', 'Fast Implementation Specialist', 'codex', 'per_turn', 'Implement targeted code changes and run tests before concluding.')
    `;
    return workspace;
  }

  async listNodes(workspaceId: string): Promise<PairedNode[]> {
    const rows = await this.sql`
      select * from public.opc_paired_nodes where workspace_id = ${workspaceId} order by created_at asc
    `;
    return rows.map(mapNode);
  }

  async upsertNode(input: {
    id: string;
    workspaceId: string;
    ownerUserId: string;
    name: string;
    platform: string;
    arch: string;
    status: NodeStatus;
    capabilities: NodeCapabilities;
  }): Promise<PairedNode> {
    const rows = await this.sql`
      insert into public.opc_paired_nodes (id, workspace_id, owner_user_id, name, platform, arch, status, capabilities, last_seen_at)
      values (
        ${input.id},
        ${input.workspaceId},
        ${input.ownerUserId},
        ${input.name},
        ${input.platform},
        ${input.arch},
        ${input.status},
        ${this.sql.json(input.capabilities as never)},
        now()
      )
      on conflict (id) do update set
        name = excluded.name,
        platform = excluded.platform,
        arch = excluded.arch,
        status = excluded.status,
        capabilities = excluded.capabilities,
        last_seen_at = now()
      returning *
    `;
    return mapNode(rows[0]);
  }

  async setNodeStatus(nodeId: string, status: NodeStatus): Promise<PairedNode | null> {
    const rows = await this.sql`
      update public.opc_paired_nodes
      set status = ${status}, last_seen_at = now()
      where id = ${nodeId}
      returning *
    `;
    return rows[0] ? mapNode(rows[0]) : null;
  }

  async listAgents(workspaceId: string): Promise<Agent[]> {
    const rows = await this.sql`
      select * from public.opc_agents where workspace_id = ${workspaceId} order by created_at asc
    `;
    return rows.map(mapAgent);
  }

  async getAgent(workspaceId: string, agentId: string): Promise<Agent | null> {
    const rows = await this.sql`
      select * from public.opc_agents where workspace_id = ${workspaceId} and id = ${agentId} limit 1
    `;
    return rows[0] ? mapAgent(rows[0]) : null;
  }

  async createAgent(workspaceId: string, input: CreateAgentInput): Promise<Agent> {
    const rows = await this.sql`
      insert into public.opc_agents (workspace_id, name, role, harness, model, execution_policy, system_prompt, default_repo_path)
      values (
        ${workspaceId},
        ${input.name},
        ${input.role},
        ${input.harness},
        ${input.model},
        'per_turn',
        ${input.systemPrompt},
        ${input.defaultRepoPath}
      )
      returning *
    `;
    return mapAgent(rows[0]);
  }

  async updateAgent(
    workspaceId: string,
    agentId: string,
    patch: UpdateAgentInput,
  ): Promise<Agent | null> {
    const existing = await this.getAgent(workspaceId, agentId);
    if (!existing) return null;
    const rows = await this.sql`
      update public.opc_agents
      set
        name = ${patch.name ?? existing.name},
        role = ${patch.role ?? existing.role},
        harness = ${patch.harness ?? existing.harness},
        model = ${patch.model !== undefined ? patch.model : existing.model},
        system_prompt = ${patch.systemPrompt ?? existing.systemPrompt},
        default_repo_path = ${patch.defaultRepoPath !== undefined ? patch.defaultRepoPath : existing.defaultRepoPath},
        status = ${patch.status ?? existing.status},
        updated_at = now()
      where workspace_id = ${workspaceId} and id = ${agentId}
      returning *
    `;
    return rows[0] ? mapAgent(rows[0]) : null;
  }

  async deleteAgent(workspaceId: string, agentId: string): Promise<boolean> {
    const rows = await this.sql`
      delete from public.opc_agents where workspace_id = ${workspaceId} and id = ${agentId} returning id
    `;
    return rows.length > 0;
  }

  async listTasks(workspaceId: string): Promise<Task[]> {
    const rows = await this.sql`
      select t.*, (
        select r.id from public.opc_task_runs r
        where r.task_id = t.id
        order by r.started_at desc limit 1
      ) as latest_run_id
      from public.opc_tasks t
      where t.workspace_id = ${workspaceId}
      order by t.created_at desc
    `;
    return rows.map((row) =>
      mapTask(row, row.latest_run_id ? String(row.latest_run_id) : null),
    );
  }

  async getTask(workspaceId: string, taskId: string): Promise<Task | null> {
    const rows = await this.sql`
      select t.*, (
        select r.id from public.opc_task_runs r
        where r.task_id = t.id
        order by r.started_at desc limit 1
      ) as latest_run_id
      from public.opc_tasks t
      where t.workspace_id = ${workspaceId} and t.id = ${taskId}
      limit 1
    `;
    return rows[0]
      ? mapTask(rows[0], rows[0].latest_run_id ? String(rows[0].latest_run_id) : null)
      : null;
  }

  async createTask(workspaceId: string, input: CreateTaskInput): Promise<Task> {
    const rows = await this.sql`
      insert into public.opc_tasks (workspace_id, agent_id, assigned_node_id, title, prompt, repo_path, use_worktree, requires_approval, status)
      values (
        ${workspaceId},
        ${input.agentId},
        ${input.assignedNodeId},
        ${input.title},
        ${input.prompt},
        ${input.repoPath},
        ${input.useWorktree},
        ${input.requiresApproval},
        ${input.status}
      )
      returning *
    `;
    return mapTask(rows[0], null);
  }

  async updateTask(
    workspaceId: string,
    taskId: string,
    patch: Partial<Pick<Task, 'status' | 'assignedNodeId' | 'latestRunId'>>,
  ): Promise<Task | null> {
    const existing = await this.getTask(workspaceId, taskId);
    if (!existing) return null;
    const rows = await this.sql`
      update public.opc_tasks
      set
        status = ${patch.status ?? existing.status},
        assigned_node_id = ${patch.assignedNodeId !== undefined ? patch.assignedNodeId : existing.assignedNodeId},
        updated_at = now()
      where workspace_id = ${workspaceId} and id = ${taskId}
      returning *
    `;
    return rows[0] ? mapTask(rows[0], patch.latestRunId ?? existing.latestRunId) : null;
  }

  async listRuns(workspaceId: string, taskId?: string): Promise<TaskRun[]> {
    const rows = taskId
      ? await this.sql`
          select * from public.opc_task_runs
          where workspace_id = ${workspaceId} and task_id = ${taskId}
          order by started_at desc
        `
      : await this.sql`
          select * from public.opc_task_runs
          where workspace_id = ${workspaceId}
          order by started_at desc
        `;
    return rows.map(mapRun);
  }

  async getRun(workspaceId: string, runId: string): Promise<TaskRun | null> {
    const rows = await this.sql`
      select * from public.opc_task_runs where workspace_id = ${workspaceId} and id = ${runId} limit 1
    `;
    return rows[0] ? mapRun(rows[0]) : null;
  }

  async createRun(workspaceId: string, input: CreateRunInput): Promise<TaskRun> {
    const id = input.id ?? randomUUID();
    const rows = await this.sql`
      insert into public.opc_task_runs (id, task_id, workspace_id, node_id, harness, status)
      values (${id}, ${input.taskId}, ${workspaceId}, ${input.nodeId}, ${input.harness}, 'running')
      returning *
    `;
    return mapRun(rows[0]);
  }

  async updateRun(
    workspaceId: string,
    runId: string,
    patch: UpdateRunInput,
  ): Promise<TaskRun | null> {
    const existing = await this.getRun(workspaceId, runId);
    if (!existing) return null;
    const rows = await this.sql`
      update public.opc_task_runs
      set
        status = ${patch.status ?? existing.status},
        worktree_path = ${patch.worktreePath !== undefined ? patch.worktreePath : existing.worktreePath},
        branch_name = ${patch.branchName !== undefined ? patch.branchName : existing.branchName},
        conversation_id = ${patch.conversationId !== undefined ? patch.conversationId : existing.conversationId},
        exit_code = ${patch.exitCode !== undefined ? patch.exitCode : existing.exitCode},
        summary = ${patch.summary !== undefined ? patch.summary : existing.summary},
        log_object_key = ${patch.logObjectKey !== undefined ? patch.logObjectKey : existing.logObjectKey},
        finished_at = ${patch.finishedAt !== undefined ? patch.finishedAt : existing.finishedAt}
      where workspace_id = ${workspaceId} and id = ${runId}
      returning *
    `;
    return rows[0] ? mapRun(rows[0]) : null;
  }

  async listApprovals(workspaceId: string): Promise<Approval[]> {
    const rows = await this.sql`
      select * from public.opc_approvals where workspace_id = ${workspaceId} order by created_at desc
    `;
    return rows.map(mapApproval);
  }

  async getApproval(workspaceId: string, approvalId: string): Promise<Approval | null> {
    const rows = await this.sql`
      select * from public.opc_approvals where workspace_id = ${workspaceId} and id = ${approvalId} limit 1
    `;
    return rows[0] ? mapApproval(rows[0]) : null;
  }

  async createApproval(workspaceId: string, input: CreateApprovalInput): Promise<Approval> {
    const rows = await this.sql`
      insert into public.opc_approvals (workspace_id, task_id, title, description, action_type, payload, status)
      values (
        ${workspaceId},
        ${input.taskId},
        ${input.title},
        ${input.description},
        ${input.actionType},
        ${this.sql.json(input.payload as never)},
        'pending'
      )
      returning *
    `;
    return mapApproval(rows[0]);
  }

  async decideApproval(
    workspaceId: string,
    approvalId: string,
    decision: Exclude<ApprovalStatus, 'pending'>,
    decidedBy: string,
  ): Promise<Approval | null> {
    const rows = await this.sql`
      update public.opc_approvals
      set status = ${decision}, decided_by = ${decidedBy}, decided_at = now()
      where workspace_id = ${workspaceId} and id = ${approvalId}
      returning *
    `;
    return rows[0] ? mapApproval(rows[0]) : null;
  }

  async listArtifacts(workspaceId: string, runId: string): Promise<Artifact[]> {
    const rows = await this.sql`
      select * from public.opc_artifacts where workspace_id = ${workspaceId} and run_id = ${runId} order by created_at asc
    `;
    return rows.map(mapArtifact);
  }
}

export function createStore(config: ControlPlaneConfig): ControlPlaneStore {
  if (config.databaseUrl) {
    return new PostgresStore(config.databaseUrl, config.databasePrepare);
  }
  return new MemoryStore(true);
}
