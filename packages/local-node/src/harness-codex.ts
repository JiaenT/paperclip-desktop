import type { RunStreamChunk } from '@opc/shared';
import {
  runNdjsonHarnessProcess,
  type HarnessExecutionResult,
  type HarnessInvocation,
} from './harness-runner.js';

export interface CodexTurnOptions {
  binaryPath: string;
  cwd: string;
  prompt: string;
  systemPrompt?: string;
  model?: string | null;
  env?: NodeJS.ProcessEnv;
}

export function buildCodexInvocation(opts: CodexTurnOptions): HarnessInvocation {
  const args = ['exec', '--json', '-C', opts.cwd];
  if (opts.model?.trim()) {
    args.push('-m', opts.model.trim());
  }

  const effectivePrompt = opts.systemPrompt?.trim()
    ? `${opts.systemPrompt.trim()}\n\n${opts.prompt}`
    : opts.prompt;
  args.push('--', effectivePrompt);

  return {
    command: opts.binaryPath,
    args,
    cwd: opts.cwd,
    env: {
      ...process.env,
      ...opts.env,
    },
  };
}

export function runCodexTurn(
  runId: string,
  opts: CodexTurnOptions,
  onChunk: (chunk: RunStreamChunk) => void,
  signal?: AbortSignal,
): Promise<HarnessExecutionResult> {
  return runNdjsonHarnessProcess(runId, buildCodexInvocation(opts), onChunk, signal);
}
