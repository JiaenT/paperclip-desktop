import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, CheckmarkCircle01Icon, Shield01Icon } from '@hugeicons/core-free-icons';
import type { Approval, Task } from '@opc/shared';
import { GlassButton, GlassSlideToConfirm } from '@/components/liquid-glass';
import { toast } from '@/components/liquid-glass/glass-toast';
import { StatusPill } from '@/components/StatusPill';

interface ApprovalsPageProps {
  approvals: Approval[];
  tasks: Task[];
  onApprove: (approvalId: string) => Promise<void>;
  onReject: (approvalId: string) => Promise<void>;
}

export function ApprovalsPage({
  approvals,
  tasks,
  onApprove,
  onReject,
}: ApprovalsPageProps) {
  const pending = approvals.filter((a) => a.status === 'pending');
  const history = approvals.filter((a) => a.status !== 'pending');

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto pr-1">
      <div className="opc-panel rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <HugeiconsIcon icon={Shield01Icon} size={18} />
          <h1 className="text-xl font-semibold tracking-tight">Execution Approvals</h1>
        </div>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          High-impact tasks pause here before dispatching to your paired Mac node. Slide to approve and launch immediately.
        </p>
      </div>

      {pending.length === 0 ? (
        <div className="opc-panel flex items-center gap-3 rounded-2xl p-6 text-sm text-[var(--muted-foreground)]">
          <HugeiconsIcon icon={CheckmarkCircle01Icon} size={18} />
          <span>No pending approvals. All dispatched runs are clear.</span>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {pending.map((approval) => {
            const task = tasks.find((t) => t.id === approval.taskId);
            return (
              <div
                key={approval.id}
                className="opc-panel flex flex-col gap-4 rounded-2xl p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold">{approval.title}</h2>
                      <StatusPill tone="warning">pending</StatusPill>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {approval.description}
                    </p>
                    {task?.repoPath && (
                      <p className="font-mono text-xs text-[var(--muted-foreground)]">
                        Repo: {task.repoPath} {task.useWorktree ? '(Isolated Worktree)' : ''}
                      </p>
                    )}
                  </div>

                  <GlassButton
                    size="md"
                    className="text-rose-600 dark:text-rose-300"
                    icon={<HugeiconsIcon icon={Cancel01Icon} />}
                    onClick={async () => {
                      await onReject(approval.id);
                      toast('Approval rejected');
                    }}
                  >
                    Reject
                  </GlassButton>
                </div>

                <div className="max-w-md">
                  <GlassSlideToConfirm
                    size="md"
                    pendingLabel="Dispatching…"
                    successLabel="Approved & Running"
                    onConfirm={async () => {
                      await onApprove(approval.id);
                      toast.success('Approved and dispatched to Mac node');
                    }}
                    onConfirmError={(err) =>
                      toast.error(err instanceof Error ? err.message : 'Approval failed')
                    }
                  >
                    Slide to approve & run on Mac
                  </GlassSlideToConfirm>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {history.length > 0 && (
        <div className="opc-panel rounded-2xl p-5">
          <h2 className="mb-3 text-sm font-semibold text-[var(--muted-foreground)]">
            Recent Decisions
          </h2>
          <div className="flex flex-col gap-2">
            {history.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] px-3 py-2 text-xs"
              >
                <span className="font-medium">{item.title}</span>
                <StatusPill tone={item.status === 'approved' ? 'success' : 'danger'}>
                  {item.status}
                </StatusPill>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
