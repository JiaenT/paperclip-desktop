import type { RunStreamChunk } from '@opc/shared';
import {
  runNdjsonHarnessProcess,
  type HarnessExecutionResult,
  type HarnessInvocation,
} from './harness-runner.js';

export interface AntigravityTurnOptions {
  binaryPath: string;
  cwd: string;
  prompt: string;
  systemPrompt?: string;
  model?: string | null;
  conversationId?: string | null;
  env?: NodeJS.ProcessEnv;
}

export function buildAntigravityInvocation(opts: AntigravityTurnOptions): HarnessInvocation {
  const args = ['--print', '--output-format', 'stream-json', '--mode', 'accept-edits'];
  if (opts.model?.trim()) {
    args.push('--model', opts.model.trim());
  }
  if (opts.conversationId?.trim()) {
    args.push('--resume', opts.conversationId.trim());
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
      AGY_CLI_DISABLE_AUTO_UPDATE: '1',
    },
  };
}

export function runAntigravityTurn(
  runId: string,
  opts: AntigravityTurnOptions,
  onChunk: (chunk: RunStreamChunk) => void,
  signal?: AbortSignal,
): Promise<HarnessExecutionResult> {
  return runNdjsonHarnessProcess(runId, buildAntigravityInvocation(opts), onChunk, signal);
}
