import type { ReactNode } from 'react';

export function StatusPill({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
  children: ReactNode;
}) {
  const toneClass =
    tone === 'success'
      ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
      : tone === 'warning'
        ? 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300'
        : tone === 'danger'
          ? 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300'
          : tone === 'accent'
            ? 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300'
            : 'border-[var(--border)] bg-black/5 text-[var(--muted-foreground)] dark:bg-white/5';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${toneClass}`}
    >
      {children}
    </span>
  );
}
