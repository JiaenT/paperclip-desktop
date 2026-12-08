import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface WorktreeHandle {
  repoRoot: string;
  worktreePath: string;
  branchName: string;
}

export function resolveDefaultWorktreesRoot(): string {
  return path.join(os.homedir(), '.opc', 'worktrees');
}

function sanitizeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'task';
}

export async function resolveGitRepoRoot(repoPath: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', repoPath, 'rev-parse', '--show-toplevel'], {
    timeout: 5_000,
  });
  return stdout.trim();
}

/**
 * Creates an isolated Git worktree and branch for a single task execution.
 */
export async function createTaskWorktree(
  repoPath: string,
  taskId: string,
  worktreesRoot: string = resolveDefaultWorktreesRoot(),
): Promise<WorktreeHandle> {
  const repoRoot = await resolveGitRepoRoot(repoPath);
  const shortId = sanitizeSegment(taskId).slice(0, 12);
  const suffix = Date.now().toString(36).slice(-4);
  const dirName = `${shortId}-${suffix}`;
  const branchName = `opc/task-${dirName}`;
  const worktreePath = path.join(worktreesRoot, dirName);

  await mkdir(worktreesRoot, { recursive: true });
  await execFileAsync(
    'git',
    ['-C', repoRoot, 'worktree', 'add', '-b', branchName, worktreePath, 'HEAD'],
    { timeout: 15_000 },
  );

  return {
    repoRoot,
    worktreePath,
    branchName,
  };
}

/**
 * Captures concise git status and diff statistics inside a worktree after execution.
 */
export async function captureWorktreeSummary(worktreePath: string): Promise<string | null> {
  if (!existsSync(worktreePath)) return null;
  try {
    const [{ stdout: statusOut }, { stdout: diffOut }] = await Promise.all([
      execFileAsync('git', ['-C', worktreePath, 'status', '--short'], { timeout: 5_000 }),
      execFileAsync('git', ['-C', worktreePath, 'diff', '--stat'], { timeout: 5_000 }),
    ]);
    const parts = [statusOut.trim(), diffOut.trim()].filter(Boolean);
    return parts.length > 0 ? parts.join('\n') : 'Clean working tree (no uncommitted edits)';
  } catch {
    return null;
  }
}

/**
 * Removes an isolated worktree without deleting the repository's commit history.
 */
export async function removeTaskWorktree(
  repoRoot: string,
  worktreePath: string,
): Promise<void> {
  await execFileAsync('git', ['-C', repoRoot, 'worktree', 'remove', '--force', worktreePath], {
    timeout: 15_000,
  });
}
