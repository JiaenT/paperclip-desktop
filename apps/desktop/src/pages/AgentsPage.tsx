import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Delete02Icon, Folder01Icon, PlusSignIcon, Robot01Icon } from '@hugeicons/core-free-icons';
import type { Agent, HarnessKind } from '@opc/shared';
import { GlassButton } from '@/components/liquid-glass';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
  GlassDialogTrigger,
} from '@/components/liquid-glass/glass-dialog';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { toast } from '@/components/liquid-glass/glass-toast';
import { StatusPill } from '@/components/StatusPill';

interface AgentsPageProps {
  agents: Agent[];
  onCreateAgent: (input: {
    name: string;
    role: string;
    harness: HarnessKind;
    model: string | null;
    systemPrompt: string;
    defaultRepoPath: string | null;
  }) => Promise<void>;
  onDeleteAgent: (agentId: string) => Promise<void>;
  onPickDirectory: () => Promise<string | null>;
}

const HARNESS_OPTIONS = [
  { value: 'antigravity', label: 'Antigravity CLI (agy)' },
  { value: 'codex', label: 'OpenAI Codex CLI (codex)' },
];

export function AgentsPage({
  agents,
  onCreateAgent,
  onDeleteAgent,
  onPickDirectory,
}: AgentsPageProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('Staff Engineer');
  const [harness, setHarness] = useState<HarnessKind>('antigravity');
  const [model, setModel] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [defaultRepoPath, setDefaultRepoPath] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) {
      toast.error('Please give the agent a name');
      return;
    }
    setSubmitting(true);
    try {
      await onCreateAgent({
        name: name.trim(),
        role: role.trim() || 'Engineer',
        harness,
        model: model.trim() || null,
        systemPrompt: systemPrompt.trim(),
        defaultRepoPath: defaultRepoPath.trim() || null,
      });
      toast.success(`Created ${name.trim()} (${harness})`);
      setName('');
      setModel('');
      setSystemPrompt('');
      setDefaultRepoPath('');
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create agent');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      <div className="opc-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Agents</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            V1 strictly locks execution to local <span className="font-mono">Codex</span> and{' '}
            <span className="font-mono">Antigravity</span> harnesses under <span className="font-mono">per_turn</span> policy.
          </p>
        </div>

        <GlassDialog open={open} onOpenChange={setOpen}>
          <GlassDialogTrigger
            material="tinted"
            className="bg-blue-600 text-white"
            icon={<HugeiconsIcon icon={PlusSignIcon} />}
          >
            New Agent
          </GlassDialogTrigger>
          <GlassDialogContent className="w-[min(92vw,520px)]">
            <GlassDialogTitle>Create OPC Agent</GlassDialogTitle>
            <GlassDialogDescription>
              Bind an agent profile to either Codex or Antigravity running on your paired Mac node.
            </GlassDialogDescription>

            <div className="mt-4 flex flex-col gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--muted-foreground)]">Agent Name</label>
                <GlassInput
                  placeholder="e.g. Mac Release Reviewer"
                  value={name}
                  onValueChange={setName}
                  size="md"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--muted-foreground)]">Role</label>
                  <GlassInput
                    placeholder="Engineer"
                    value={role}
                    onValueChange={setRole}
                    size="md"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[var(--muted-foreground)]">Model Override (optional)</label>
                  <GlassInput
                    placeholder="Default CLI model"
                    value={model}
                    onValueChange={setModel}
                    size="md"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <GlassSelect
                  label="Execution Harness"
                  options={HARNESS_OPTIONS}
                  value={harness}
                  onValueChange={(next) => {
                    if (next === 'codex' || next === 'antigravity') setHarness(next);
                  }}
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--muted-foreground)]">Default Repository Folder</label>
                <div className="flex items-center gap-2">
                  <GlassInput
                    placeholder="/Users/.../repo (optional)"
                    value={defaultRepoPath}
                    onValueChange={setDefaultRepoPath}
                    size="md"
                    className="flex-1"
                  />
                  <GlassButton
                    size="md"
                    icon={<HugeiconsIcon icon={Folder01Icon} />}
                    onClick={async () => {
                      const picked = await onPickDirectory();
                      if (picked) setDefaultRepoPath(picked);
                    }}
                  >
                    Browse
                  </GlassButton>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[var(--muted-foreground)]">System Prompt</label>
                <textarea
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder="Optional instructions prepended to each turn..."
                  className="w-full rounded-xl border border-[var(--border)] bg-black/5 px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] dark:bg-white/5"
                />
              </div>
            </div>

            <GlassDialogFooter>
              <GlassDialogClose>Cancel</GlassDialogClose>
              <GlassButton
                material="tinted"
                className="bg-blue-600 text-white"
                disabled={submitting}
                onClick={handleCreate}
              >
                {submitting ? 'Creating…' : 'Create Agent'}
              </GlassButton>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {agents.map((agent) => (
          <div key={agent.id} className="opc-panel flex flex-col justify-between gap-3 rounded-2xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-black/5 dark:bg-white/5">
                  <HugeiconsIcon icon={Robot01Icon} size={18} />
                </div>
                <div>
                  <h2 className="text-base font-semibold">{agent.name}</h2>
                  <p className="text-xs text-[var(--muted-foreground)]">{agent.role}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusPill tone={agent.harness === 'antigravity' ? 'accent' : 'success'}>
                  {agent.harness}
                </StatusPill>
                <StatusPill>{agent.executionPolicy}</StatusPill>
              </div>
            </div>

            {agent.systemPrompt && (
              <p className="line-clamp-2 text-xs text-[var(--muted-foreground)]">
                {agent.systemPrompt}
              </p>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs">
              <span className="truncate font-mono text-[var(--muted-foreground)]">
                {agent.defaultRepoPath ?? 'No default repo bound'}
              </span>
              <GlassButton
                size="sm"
                className="text-rose-600 dark:text-rose-300"
                icon={<HugeiconsIcon icon={Delete02Icon} />}
                onClick={async () => {
                  try {
                    await onDeleteAgent(agent.id);
                    toast('Agent removed');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Cannot delete agent with existing tasks');
                  }
                }}
              >
                Delete
              </GlassButton>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
