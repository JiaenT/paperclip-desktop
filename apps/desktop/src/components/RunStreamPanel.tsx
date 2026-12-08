import { useEffect, useRef } from 'react';
import type { RunStreamChunk, TaskRun } from '@opc/shared';

interface RunStreamPanelProps {
  run: TaskRun | null;
  chunks: RunStreamChunk[];
}

/**
 * High-density plain DOM console for streaming Codex / Antigravity output.
 * Intentionally avoids WebGL2 Liquid Glass surfaces inside streaming rows per layout.md.
 */
export function RunStreamPanel({ run, chunks }: RunStreamPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [chunks.length]);

  if (!run) {
    return (
      <div className="opc-console flex h-full min-h-[260px] items-center justify-center rounded-xl p-6 text-xs text-slate-400">
        Select a task with an active or completed run to inspect streaming Codex / Antigravity logs.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-[260px] flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-[var(--border)] px-2 py-0.5 font-mono">
            {run.harness}
          </span>
          <span className="rounded-md border border-[var(--border)] px-2 py-0.5 font-mono">
            {run.status}
          </span>
          {run.branchName && (
            <span className="rounded-md border border-[var(--border)] px-2 py-0.5 font-mono">
              branch: {run.branchName}
            </span>
          )}
        </div>
        {run.exitCode !== null && (
          <span className="font-mono">exit: {run.exitCode}</span>
        )}
      </div>

      {run.worktreePath && (
        <div className="truncate rounded-lg border border-[var(--border)] bg-black/5 px-3 py-1.5 font-mono text-[11px] dark:bg-white/5">
          Worktree: {run.worktreePath}
        </div>
      )}

      <div
        ref={scrollRef}
        className="opc-console min-h-0 flex-1 overflow-auto rounded-xl p-3 text-xs leading-relaxed"
      >
        {chunks.length === 0 ? (
          <div className="text-slate-500">
            {run.status === 'running' ? 'Waiting for runner stream output…' : 'No stream chunks captured for this run.'}
          </div>
        ) : (
          chunks.map((chunk, idx) => (
            <div
              key={`${chunk.runId}-${chunk.seq}-${idx}`}
              className={
                chunk.stream === 'stderr'
                  ? 'whitespace-pre-wrap text-rose-300'
                  : chunk.stream === 'event'
                    ? 'whitespace-pre-wrap text-sky-200'
                    : 'whitespace-pre-wrap text-emerald-100'
              }
            >
              <span className="mr-2 select-none text-slate-500">
                [{chunk.seq.toString().padStart(3, '0')}]
              </span>
              {chunk.text}
            </div>
          ))
        )}
      </div>

      {(run.summary || run.diffSummary) && (
        <div className="space-y-1 rounded-xl border border-[var(--border)] p-3 text-xs">
          {run.summary && (
            <div>
              <span className="font-semibold">Summary: </span>
              <span className="text-[var(--muted-foreground)]">{run.summary}</span>
            </div>
          )}
          {run.diffSummary && (
            <pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] text-[var(--muted-foreground)]">
              {run.diffSummary}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
