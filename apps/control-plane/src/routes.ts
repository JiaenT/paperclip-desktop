import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { SUPPORTED_HARNESSES, type Workspace } from '@opc/shared';
import type { AuthenticatedActor, VerifyTokenFn } from './auth.js';
import type { ControlPlaneConfig } from './config.js';
import type { NodeHub } from './node-hub.js';
import type { RunLogArchiveService } from './storage.js';
import type { ControlPlaneStore } from './store.js';

interface AuthedRequest extends Request {
  actor?: AuthenticatedActor;
  workspace?: Workspace;
}

const createAgentSchema = z.object({
  name: z.string().trim().min(1).max(80),
  role: z.string().trim().min(1).max(80).default('Engineer'),
  harness: z.enum(SUPPORTED_HARNESSES),
  model: z.string().trim().max(120).nullable().optional(),
  systemPrompt: z.string().max(4000).default(''),
  defaultRepoPath: z.string().trim().max(500).nullable().optional(),
});

const updateAgentSchema = createAgentSchema.partial();

const createTaskSchema = z.object({
  agentId: z.string().uuid(),
  assignedNodeId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(16000),
  repoPath: z.string().trim().max(500).nullable().optional(),
  useWorktree: z.boolean().default(true),
  requiresApproval: z.boolean().default(false),
});

export function createApiRouter(deps: {
  config: ControlPlaneConfig;
  store: ControlPlaneStore;
  logArchive: RunLogArchiveService;
  nodeHub: NodeHub;
  verifyToken: VerifyTokenFn;
}): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      mode: deps.config.localDev && !deps.config.supabaseUrl ? 'local-dev' : 'supabase',
      onlineNodes: deps.nodeHub.getOnlineNodeCount(),
      harnesses: SUPPORTED_HARNESSES,
      timestamp: new Date().toISOString(),
    });
  });

  const requireAuth = async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const actor = await deps.verifyToken(req.headers.authorization);
    if (!actor) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const workspace = await deps.store.ensureUserWorkspace(actor.userId);
    req.actor = actor;
    req.workspace = workspace;
    next();
  };

  router.use(requireAuth);

  router.get('/workspace', (req: AuthedRequest, res) => {
    res.json({ workspace: req.workspace, actor: req.actor });
  });

  router.get('/nodes', async (req: AuthedRequest, res) => {
    const nodes = await deps.store.listNodes(req.workspace!.id);
    res.json({ nodes });
  });

  router.get('/agents', async (req: AuthedRequest, res) => {
    const agents = await deps.store.listAgents(req.workspace!.id);
    res.json({ agents });
  });

  router.post('/agents', async (req: AuthedRequest, res) => {
    const parsed = createAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid agent payload', details: parsed.error.flatten() });
      return;
    }
    const agent = await deps.store.createAgent(req.workspace!.id, {
      name: parsed.data.name,
      role: parsed.data.role,
      harness: parsed.data.harness,
      model: parsed.data.model ?? null,
      systemPrompt: parsed.data.systemPrompt,
      defaultRepoPath: parsed.data.defaultRepoPath ?? null,
    });
    deps.nodeHub.broadcast(req.workspace!.id, { type: 'agent.updated', agent });
    res.status(201).json({ agent });
  });

  router.patch('/agents/:id', async (req: AuthedRequest, res) => {
    const parsed = updateAgentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid agent patch', details: parsed.error.flatten() });
      return;
    }
    const agent = await deps.store.updateAgent(req.workspace!.id, String(req.params.id), parsed.data);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    deps.nodeHub.broadcast(req.workspace!.id, { type: 'agent.updated', agent });
    res.json({ agent });
  });

  router.delete('/agents/:id', async (req: AuthedRequest, res) => {
    const deleted = await deps.store.deleteAgent(req.workspace!.id, String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    res.status(204).end();
  });

  router.get('/tasks', async (req: AuthedRequest, res) => {
    const [tasks, runs] = await Promise.all([
      deps.store.listTasks(req.workspace!.id),
      deps.store.listRuns(req.workspace!.id),
    ]);
    res.json({ tasks, runs });
  });

  router.post('/tasks', async (req: AuthedRequest, res) => {
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task payload', details: parsed.error.flatten() });
      return;
    }
    const workspaceId = req.workspace!.id;
    const agent = await deps.store.getAgent(workspaceId, parsed.data.agentId);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }

    const task = await deps.store.createTask(workspaceId, {
      agentId: agent.id,
      assignedNodeId: parsed.data.assignedNodeId ?? null,
      title: parsed.data.title,
      prompt: parsed.data.prompt,
      repoPath: parsed.data.repoPath ?? agent.defaultRepoPath,
      useWorktree: parsed.data.useWorktree,
      requiresApproval: parsed.data.requiresApproval,
      status: parsed.data.requiresApproval ? 'awaiting_approval' : 'queued',
    });

    let approval = null;
    let run = null;

    if (parsed.data.requiresApproval) {
      approval = await deps.store.createApproval(workspaceId, {
        taskId: task.id,
        title: `Approve task: ${task.title}`,
        description: `Dispatch ${agent.name} (${agent.harness}) to local Mac node.`,
        actionType: 'execute_task',
        payload: {
          harness: agent.harness,
          useWorktree: task.useWorktree,
          repoPath: task.repoPath,
        },
      });
      deps.nodeHub.broadcast(workspaceId, { type: 'approval.updated', approval });
    } else {
      run = await deps.nodeHub.dispatchTask(workspaceId, task, agent);
    }

    const refreshedTask = (await deps.store.getTask(workspaceId, task.id)) ?? task;
    deps.nodeHub.broadcast(workspaceId, { type: 'task.updated', task: refreshedTask });
    res.status(201).json({ task: refreshedTask, approval, run });
  });

  router.post('/tasks/:id/run', async (req: AuthedRequest, res) => {
    const workspaceId = req.workspace!.id;
    const task = await deps.store.getTask(workspaceId, String(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const agent = await deps.store.getAgent(workspaceId, task.agentId);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found' });
      return;
    }
    const run = await deps.nodeHub.dispatchTask(workspaceId, task, agent);
    if (!run) {
      res.status(409).json({ error: 'No online Mac node paired with this workspace' });
      return;
    }
    res.status(201).json({ run });
  });

  router.post('/tasks/:id/cancel', async (req: AuthedRequest, res) => {
    const workspaceId = req.workspace!.id;
    const task = await deps.store.getTask(workspaceId, String(req.params.id));
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    if (!task.latestRunId) {
      const updated = await deps.store.updateTask(workspaceId, task.id, { status: 'cancelled' });
      if (updated) deps.nodeHub.broadcast(workspaceId, { type: 'task.updated', task: updated });
      res.json({ cancelled: true, task: updated });
      return;
    }
    const sent = deps.nodeHub.cancelRun(task.latestRunId);
    res.json({ cancelled: sent, runId: task.latestRunId });
  });

  router.get('/runs/:id', async (req: AuthedRequest, res) => {
    const run = await deps.store.getRun(req.workspace!.id, String(req.params.id));
    if (!run) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }
    res.json({ run });
  });

  router.get('/runs/:id/logs', async (req: AuthedRequest, res) => {
    const run = await deps.store.getRun(req.workspace!.id, String(req.params.id));
    if (!run) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }
    const chunks = await deps.logArchive.readRunLogs(run.id, run.logObjectKey);
    res.json({ runId: run.id, chunks });
  });

  router.get('/approvals', async (req: AuthedRequest, res) => {
    const approvals = await deps.store.listApprovals(req.workspace!.id);
    res.json({ approvals });
  });

  router.post('/approvals/:id/approve', async (req: AuthedRequest, res) => {
    const workspaceId = req.workspace!.id;
    const existing = await deps.store.getApproval(workspaceId, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Approval not found' });
      return;
    }
    if (existing.status !== 'pending') {
      res.status(409).json({ error: `Approval already ${existing.status}` });
      return;
    }
    const approval = await deps.store.decideApproval(
      workspaceId,
      existing.id,
      'approved',
      req.actor!.userId,
    );
    if (approval) {
      deps.nodeHub.broadcast(workspaceId, { type: 'approval.updated', approval });
    }

    const task = await deps.store.getTask(workspaceId, existing.taskId);
    let run = null;
    if (task) {
      const queued = await deps.store.updateTask(workspaceId, task.id, { status: 'queued' });
      const agent = await deps.store.getAgent(workspaceId, task.agentId);
      if (queued && agent) {
        run = await deps.nodeHub.dispatchTask(workspaceId, queued, agent);
      }
      const latestTask = await deps.store.getTask(workspaceId, task.id);
      if (latestTask) {
        deps.nodeHub.broadcast(workspaceId, { type: 'task.updated', task: latestTask });
      }
    }

    res.json({ approval, run });
  });

  router.post('/approvals/:id/reject', async (req: AuthedRequest, res) => {
    const workspaceId = req.workspace!.id;
    const existing = await deps.store.getApproval(workspaceId, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'Approval not found' });
      return;
    }
    if (existing.status !== 'pending') {
      res.status(409).json({ error: `Approval already ${existing.status}` });
      return;
    }
    const approval = await deps.store.decideApproval(
      workspaceId,
      existing.id,
      'rejected',
      req.actor!.userId,
    );
    if (approval) {
      deps.nodeHub.broadcast(workspaceId, { type: 'approval.updated', approval });
    }
    const updatedTask = await deps.store.updateTask(workspaceId, existing.taskId, {
      status: 'cancelled',
    });
    if (updatedTask) {
      deps.nodeHub.broadcast(workspaceId, { type: 'task.updated', task: updatedTask });
    }
    res.json({ approval, task: updatedTask });
  });

  return router;
}
