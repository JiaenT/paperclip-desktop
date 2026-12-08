import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { LocalNodeDaemon } from '@opc/local-node';
import type { LiveEvent } from '@opc/shared';
import { LOCAL_DEV_BEARER_TOKEN } from './auth.js';
import { createControlPlaneServer, type ControlPlaneServer } from './server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tempDirs: string[] = [];
const servers: ControlPlaneServer[] = [];
const daemons: LocalNodeDaemon[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()?.stop();
  }
  while (servers.length > 0) {
    await servers.pop()?.stop();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('supabase schema invariants', () => {
  it('defines multi-tenant opc tables, RLS policies, and strict codex/antigravity constraint', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../../supabase/migrations/0001_opc_initial_schema.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');
    for (const table of [
      'opc_workspaces',
      'opc_paired_nodes',
      'opc_agents',
      'opc_tasks',
      'opc_task_runs',
      'opc_approvals',
      'opc_artifacts',
    ]) {
      expect(sql).toContain(`public.${table}`);
      expect(sql).toContain(`alter table public.${table} enable row level security`);
    }
    expect(sql).toContain("harness in ('codex', 'antigravity')");
    expect(sql).toContain("execution_policy in ('per_turn')");
  });
});

describe('control-plane & local-node integration', () => {
  it('connects LocalNodeDaemon over WebSocket, enforces harness allowlist, and dispatches approved tasks', async () => {
    const tmpDir = makeTempDir('opc-cp-int-');
    const mockCodex = path.join(tmpDir, 'codex');
    writeFileSync(
      mockCodex,
      [
        '#!/usr/bin/env node',
        'const args = process.argv.slice(2);',
        'if (args[0] === "--version") { console.log("codex 0.170.0-mock"); process.exit(0); }',
        'console.log(JSON.stringify({ type: "session", thread_id: "thr-123" }));',
        'console.log(JSON.stringify({ type: "done", summary: "Executed mock codex task" }));',
      ].join('\n'),
      'utf8',
    );
    chmodSync(mockCodex, 0o755);

    const cp = createControlPlaneServer({
      port: 0,
      host: '127.0.0.1',
      localDev: true,
      databaseUrl: null,
      supabaseUrl: null,
      storageProvider: 'local',
      storageLocalDir: path.join(tmpDir, 'artifacts'),
    });
    servers.push(cp);
    const info = await cp.start();

    const headers = {
      Authorization: `Bearer ${LOCAL_DEV_BEARER_TOKEN}`,
      'Content-Type': 'application/json',
    };

    const healthRes = await fetch(`${info.url}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { mode: string; harnesses: string[] };
    expect(health.mode).toBe('local-dev');
    expect(health.harnesses).toEqual(['codex', 'antigravity']);

    const liveEvents: LiveEvent[] = [];
    const liveWs = new WebSocket(`${info.wsUrl}/ws/live?token=${LOCAL_DEV_BEARER_TOKEN}`);
    await new Promise<void>((resolve) => liveWs.once('open', () => resolve()));
    liveWs.on('message', (data) => {
      liveEvents.push(JSON.parse(data.toString('utf8')) as LiveEvent);
    });

    const nodeId = '11111111-1111-4111-8111-111111111111';
    const daemon = new LocalNodeDaemon({
      nodeId,
      nodeName: 'Test-Mac-Studio',
      controlPlaneWsUrl: `${info.wsUrl}/ws/node`,
      authToken: LOCAL_DEV_BEARER_TOKEN,
      customPaths: { codex: mockCodex },
      logDir: path.join(tmpDir, 'node-logs'),
      worktreesRoot: path.join(tmpDir, 'worktrees'),
    });
    daemons.push(daemon);
    await daemon.start();

    // Wait until node registers in /api/nodes
    let nodes: Array<{ id: string; status: string }> = [];
    for (let i = 0; i < 30; i += 1) {
      const res = await fetch(`${info.url}/api/nodes`, { headers });
      const body = (await res.json()) as { nodes: Array<{ id: string; status: string }> };
      if (body.nodes.some((n) => n.id === nodeId && n.status === 'online')) {
        nodes = body.nodes;
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(nodes.some((n) => n.id === nodeId && n.status === 'online')).toBe(true);

    // Unsupported harnesses are rejected cleanly
    const badAgentRes = await fetch(`${info.url}/api/agents`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Unsupported', harness: 'claude' }),
    });
    expect(badAgentRes.status).toBe(400);

    // Create supported Codex agent
    const agentRes = await fetch(`${info.url}/api/agents`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Codex Test Runner',
        role: 'Verifier',
        harness: 'codex',
        model: 'gpt-5-codex',
        systemPrompt: '',
      }),
    });
    expect(agentRes.status).toBe(201);
    const { agent } = (await agentRes.json()) as { agent: { id: string } };

    // Create approval-gated task
    const taskRes = await fetch(`${info.url}/api/tasks`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        agentId: agent.id,
        title: 'Run mock codex verification',
        prompt: 'Verify end-to-end dispatch',
        useWorktree: false,
        requiresApproval: true,
      }),
    });
    expect(taskRes.status).toBe(201);
    const { task, approval } = (await taskRes.json()) as {
      task: { id: string; status: string };
      approval: { id: string; status: string };
    };
    expect(task.status).toBe('awaiting_approval');
    expect(approval.status).toBe('pending');

    // Approve -> triggers dispatch -> node runs mock codex -> completes
    const approveRes = await fetch(`${info.url}/api/approvals/${approval.id}/approve`, {
      method: 'POST',
      headers,
    });
    expect(approveRes.status).toBe(200);
    const approveBody = (await approveRes.json()) as {
      approval: { status: string };
      run: { id: string } | null;
    };
    expect(approveBody.approval.status).toBe('approved');
    expect(approveBody.run?.id).toBeTruthy();

    let finalStatus = 'running';
    for (let i = 0; i < 40; i += 1) {
      const runRes = await fetch(`${info.url}/api/runs/${approveBody.run!.id}`, { headers });
      const runJson = (await runRes.json()) as { run: { status: string; summary: string | null } };
      if (runJson.run.status !== 'running') {
        finalStatus = runJson.run.status;
        expect(runJson.run.summary).toBe('Executed mock codex task');
        break;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(finalStatus).toBe('succeeded');

    const logsRes = await fetch(`${info.url}/api/runs/${approveBody.run!.id}/logs`, { headers });
    expect(logsRes.status).toBe(200);
    const logsJson = (await logsRes.json()) as { chunks: Array<{ text: string }> };
    expect(logsJson.chunks.length).toBeGreaterThanOrEqual(2);
    expect(liveEvents.some((ev) => ev.type === 'run.updated')).toBe(true);

    liveWs.close();
  });
});
