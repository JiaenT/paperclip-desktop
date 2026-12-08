import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle01Icon,
  CloudIcon,
  CommandLineIcon,
  LaptopIcon,
  PlusSignIcon,
  RefreshIcon,
  Robot01Icon,
  Shield01Icon,
} from '@hugeicons/core-free-icons';
import type { LocalNodeStatusSnapshot } from '@opc/local-node';
import type { Agent, Approval, NodeCapabilities, PairedNode, Task } from '@opc/shared';
import { GlassActionButton, GlassBadge, GlassButton } from '@/components/liquid-glass';
import { StatusPill } from '@/components/StatusPill';

interface DashboardPageProps {
  mode: 'local-dev' | 'cloud';
  controlPlaneUrl: string;
  nodeStatus: LocalNodeStatusSnapshot | null;
  capabilities: NodeCapabilities | null;
  nodes: PairedNode[];
  agents: Agent[];
  tasks: Task[];
  approvals: Approval[];
  onRefreshEnv: () => Promise<void>;
  onReconnectNode: () => Promise<void>;
  onNavigate: (tab: 'agents' | 'tasks' | 'approvals' | 'settings') => void;
}

export function DashboardPage({
  mode,
  controlPlaneUrl,
  nodeStatus,
  capabilities,
  nodes,
  agents,
  tasks,
  approvals,
  onRefreshEnv,
  onReconnectNode,
  onNavigate,
}: DashboardPageProps) {
  const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;
  const runningTasks = tasks.filter((t) => t.status === 'running').length;
  const onlineCloudNodes = nodes.filter((n) => n.status !== 'offline').length;

  const agy = capabilities?.harnesses.antigravity;
  const codex = capabilities?.harnesses.codex;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      {/* Top summary header */}
      <div className="opc-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">OPC Studio Overview</h1>
            <GlassBadge>{mode === 'cloud' ? 'cloud' : 'local'}</GlassBadge>
          </div>
          <p className="text-sm text-[var(--muted-foreground)]">
            Route 2 Control Plane at{' '}
            <span className="font-mono text-xs text-[var(--foreground)]">{controlPlaneUrl}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <GlassButton
            size="md"
            icon={<HugeiconsIcon icon={RefreshIcon} />}
            onClick={() => onReconnectNode()}
          >
            Reconnect Node
          </GlassButton>
          <GlassActionButton
            size="md"
            material="tinted"
            className="bg-blue-600 text-white"
            icon={<HugeiconsIcon icon={PlusSignIcon} />}
            pendingLabel="Scanning…"
            successLabel="Scanned"
            onAction={onRefreshEnv}
          >
            Re-scan Mac Tools
          </GlassActionButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="opc-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span>Paired Mac Node</span>
            <HugeiconsIcon icon={LaptopIcon} size={16} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-semibold">{onlineCloudNodes}</span>
            <StatusPill tone={nodeStatus?.connected ? 'success' : 'warning'}>
              {nodeStatus?.connected ? 'WSS Online' : 'Connecting'}
            </StatusPill>
          </div>
        </div>

        <div className="opc-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span>Configured Agents</span>
            <HugeiconsIcon icon={Robot01Icon} size={16} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-semibold">{agents.length}</span>
            <StatusPill tone="accent">Codex · Antigravity</StatusPill>
          </div>
        </div>

        <div className="opc-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span>Active Runs</span>
            <HugeiconsIcon icon={CommandLineIcon} size={16} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-semibold">{runningTasks}</span>
            <StatusPill tone={runningTasks > 0 ? 'accent' : 'neutral'}>
              {tasks.length} total tasks
            </StatusPill>
          </div>
        </div>

        <div className="opc-panel rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)]">
            <span>Pending Approvals</span>
            <HugeiconsIcon icon={Shield01Icon} size={16} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-semibold">{pendingApprovals}</span>
            <GlassButton size="sm" onClick={() => onNavigate('approvals')}>
              Review
            </GlassButton>
          </div>
        </div>
      </div>

      {/* Mac Local Execution Node & Harness Readiness */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Antigravity Card */}
        <div className="opc-panel flex flex-col justify-between gap-4 rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">Antigravity CLI (agy)</h2>
                <StatusPill tone={agy?.installed ? 'success' : 'danger'}>
                  {agy?.installed ? 'Installed' : 'Missing'}
                </StatusPill>
              </div>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Executes via <span className="font-mono">agy --print --output-format stream-json</span> (per-turn policy).
              </p>
            </div>
            <StatusPill tone={agy?.authConfigured ? 'success' : 'warning'}>
              {agy?.authConfigured ? 'Auth Ready' : 'Sign-in Needed'}
            </StatusPill>
          </div>

          <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-black/5 p-3 text-xs dark:bg-white/5">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Binary</span>
              <span className="truncate font-mono">{agy?.path ?? 'Not detected'}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Version</span>
              <span className="font-mono">{agy?.version ?? '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Credentials</span>
              <span className="truncate text-right text-[var(--muted-foreground)]">
                {agy?.authHint ?? '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <GlassButton size="md" onClick={() => onNavigate('tasks')}>
              Dispatch Antigravity Task
            </GlassButton>
          </div>
        </div>

        {/* Codex Card */}
        <div className="opc-panel flex flex-col justify-between gap-4 rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">OpenAI Codex CLI (codex)</h2>
                <StatusPill tone={codex?.installed ? 'success' : 'warning'}>
                  {codex?.installed ? 'Installed' : 'Not Found'}
                </StatusPill>
              </div>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                Executes via <span className="font-mono">codex exec --json</span> inside isolated Git worktrees.
              </p>
            </div>
            <StatusPill tone={codex?.authConfigured ? 'success' : 'warning'}>
              {codex?.authConfigured ? 'Auth Ready' : 'No Auth Found'}
            </StatusPill>
          </div>

          <div className="space-y-1.5 rounded-xl border border-[var(--border)] bg-black/5 p-3 text-xs dark:bg-white/5">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Binary</span>
              <span className="truncate font-mono">{codex?.path ?? 'Not detected in PATH'}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Version</span>
              <span className="font-mono">{codex?.version ?? '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[var(--muted-foreground)]">Credentials</span>
              <span className="truncate text-right text-[var(--muted-foreground)]">
                {codex?.authHint ?? '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            <GlassButton size="md" onClick={() => onNavigate('settings')}>
              Configure Custom Binary Path
            </GlassButton>
          </div>
        </div>
      </div>

      {/* Host Telemetry Panel */}
      <div className="opc-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <HugeiconsIcon icon={CloudIcon} size={16} />
          <span className="font-medium">Host: {capabilities?.hostname ?? nodeStatus?.nodeName ?? 'Mac'}</span>
          <span className="text-[var(--muted-foreground)]">
            {capabilities?.platform ?? 'darwin'} / {capabilities?.arch ?? 'arm64'}
          </span>
          <span className="text-[var(--muted-foreground)]">
            Git: {capabilities?.git.installed ? capabilities.git.version : 'Missing'}
          </span>
          <span className="text-[var(--muted-foreground)]">
            Node: {capabilities?.nodeVersion ?? '—'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-300">
          <HugeiconsIcon icon={CheckmarkCircle01Icon} size={15} />
          <span>Hot logs buffered locally at ~/.opc/logs/runs</span>
        </div>
      </div>
    </div>
  );
}
