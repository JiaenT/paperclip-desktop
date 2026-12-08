import { useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Folder01Icon,
  GitBranchIcon,
  PlayIcon,
  StopIcon,
} from '@hugeicons/core-free-icons';
import type { Agent, RunStreamChunk, Task, TaskRun } from '@opc/shared';
import { GlassActionButton, GlassButton } from '@/components/liquid-glass';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { RunStreamPanel } from '@/components/RunStreamPanel';
import { StatusPill } from '@/components/StatusPill';

interface TasksPageProps {
  agents: Agent[];
  tasks: Task[];
  runs: TaskRun[];
  runChunks: Record<string, RunStreamChunk[]>;
  selectedTaskId: string | null;
  onSelectTask: (taskId: string) => void;
  onCreateTask: (input: {
    agentId: string;
    title: string;
    prompt: string;
    repoPath: string | null;
    useWorktree: boolean;
    requiresApproval: boolean;
  }) => Promise<Task | null>;
  onRunTask: (taskId: string) => Promise<void>;
  onCancelTask: (taskId: string) => Promise<void>;
  onPickDirectory: () => Promise<string | null>;
}

function taskTone(status: Task['status']) {
  if (status === 'succeeded') return 'success' as const;
  if (status === 'running') return 'accent' as const;
  if (status === 'awaiting_approval' || status === 'queued') return 'warning' as const;
  return 'danger' as const;
}

export function TasksPage({
  agents,
  tasks,
  runs,
  runChunks,
  selectedTaskId,
  onSelectTask,
  onCreateTask,
  onRunTask,
  onCancelTask,
  onPickDirectory,
}: TasksPageProps) {
  const [agentId, setAgentId] = useState<string>(() => agents[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [repoPath, setRepoPath] = useState('');
  const [useWorktree, setUseWorktree] = useState(true);
  const [requiresApproval, setRequiresApproval] = useState(false);

  const effectiveAgentId = agents.some((a) => a.id === agentId) ? agentId : (agents[0]?.id ?? '');

  const agentOptions = useMemo(
    () =>
      agents.map((a) => ({
        value: a.id,
        label: `${a.name} (${a.harness})`,
      })),
    [agents],
  );

  const selectedTask = tasks.find((t) => t.id === selectedTaskId) ?? tasks[0] ?? null;
  const selectedRun = useMemo(() => {
    if (!selectedTask) return null;
    if (selectedTask.latestRunId) {
      const exact = runs.find((r) => r.id === selectedTask.latestRunId);
      if (exact) return exact;
    }
    return runs.find((r) => r.taskId === selectedTask.id) ?? null;
  }, [runs, selectedTask]);

  const activeChunks = selectedRun ? (runChunks[selectedRun.id] ?? []) : [];

  const handleDispatch = async () => {
    if (!effectiveAgentId) {
      toast.error('Create an Agent first');
      return;
    }
    if (!title.trim() || !prompt.trim()) {
      toast.error('Enter both a task title and prompt');
      return;
    }
    const created = await onCreateTask({
      agentId: effectiveAgentId,
      title: title.trim(),
      prompt: prompt.trim(),
      repoPath: repoPath.trim() || null,
      useWorktree,
      requiresApproval,
    });
    if (created) {
      onSelectTask(created.id);
      setTitle('');
      setPrompt('');
      toast.success(
        requiresApproval ? 'Queued for human approval' : 'Dispatched to paired Mac node',
      );
    }
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
      {/* Left column: New Task composer + Task list (plain scrollable panels) */}
      <div className="flex min-h-0 flex-col gap-3">
        <div className="opc-panel flex flex-col gap-3 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Dispatch Task</h2>
            <span className="inline-flex items-center gap-1 text-xs text-[var(--muted-foreground)]">
              <HugeiconsIcon icon={GitBranchIcon} size={14} />
              Mac Worktree Ready
            </span>
          </div>

          <GlassSelect
            label="Agent"
            options={agentOptions}
            value={effectiveAgentId || null}
            onValueChange={(next) => {
              if (next) setAgentId(next);
            }}
            placeholder="Select Codex or Antigravity agent"
            className="w-full"
          />

          <GlassInput
            placeholder="Task title (e.g. Fix auth callback bug)"
            value={title}
            onValueChange={setTitle}
            size="md"
          />

          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Instructions for Codex or Antigravity..."
            className="w-full rounded-xl border border-[var(--border)] bg-black/5 px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] dark:bg-white/5"
          />

          <div className="flex items-center gap-2">
            <GlassInput
              placeholder="Local git repo path (optional)"
              value={repoPath}
              onValueChange={setRepoPath}
              size="md"
              className="flex-1"
            />
            <GlassButton
              size="md"
              aria-label="Choose local repository directory"
              className="w-10 !px-0"
              icon={<HugeiconsIcon icon={Folder01Icon} />}
              onClick={async () => {
                const picked = await onPickDirectory();
                if (picked) setRepoPath(picked);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Switch
              checked={useWorktree}
              onChange={setUseWorktree}
              label="Git Worktree"
              size="sm"
            />
            <Switch
              checked={requiresApproval}
              onChange={setRequiresApproval}
              label="Require Approval"
              size="sm"
            />
          </div>

          <div className="pt-1">
            <GlassActionButton
              size="md"
              material="tinted"
              className="w-full bg-blue-600 text-white"
              icon={<HugeiconsIcon icon={PlayIcon} />}
              pendingLabel="Dispatching…"
              successLabel="Sent"
              onAction={handleDispatch}
              onActionError={(err) =>
                toast.error(err instanceof Error ? err.message : 'Failed to dispatch task')
              }
            >
              {requiresApproval ? 'Queue for Approval' : 'Run on Mac Node'}
            </GlassActionButton>
          </div>
        </div>

        <div className="opc-panel min-h-0 flex-1 overflow-auto rounded-2xl p-3">
          <div className="mb-2 px-1 text-xs font-medium text-[var(--muted-foreground)]">
            Tasks ({tasks.length})
          </div>
          <div className="flex flex-col gap-2">
            {tasks.map((task) => {
              const active = selectedTask?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onSelectTask(task.id)}
                  className={`flex w-full flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-blue-500/60 bg-blue-500/12'
                      : 'border-[var(--border)] bg-black/5 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 text-sm font-medium">{task.title}</span>
                    <StatusPill tone={taskTone(task.status)}>{task.status}</StatusPill>
                  </div>
                  <p className="line-clamp-2 text-xs text-[var(--muted-foreground)]">
                    {task.prompt}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right column: Live Streaming Console */}
      <div className="opc-panel flex min-h-0 flex-col gap-3 rounded-2xl p-5">
        {selectedTask ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold">{selectedTask.title}</h2>
                  <StatusPill tone={taskTone(selectedTask.status)}>
                    {selectedTask.status}
                  </StatusPill>
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">{selectedTask.prompt}</p>
              </div>

              <div className="flex items-center gap-3">
                {selectedTask.status === 'running' ? (
                  <GlassButton
                    size="md"
                    className="text-rose-600 dark:text-rose-300"
                    icon={<HugeiconsIcon icon={StopIcon} />}
                    onClick={() => onCancelTask(selectedTask.id)}
                  >
                    Stop Run
                  </GlassButton>
                ) : (
                  <GlassButton
                    size="md"
                    material="tinted"
                    className="bg-blue-600 text-white"
                    icon={<HugeiconsIcon icon={PlayIcon} />}
                    onClick={() => onRunTask(selectedTask.id)}
                  >
                    Re-run
                  </GlassButton>
                )}
              </div>
            </div>

            <div className="min-h-0 flex-1">
              <RunStreamPanel run={selectedRun} chunks={activeChunks} />
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-[var(--muted-foreground)]">
            Create or select a task to watch live Codex / Antigravity execution.
          </div>
        )}
      </div>
    </div>
  );
}
