import { spawn } from 'node:child_process';
import treeKill from 'tree-kill';
import type { RunStreamChunk, StreamChannel } from '@opc/shared';
import { createLineSplitter, tryParseJsonRecord } from './ndjson.js';

export interface HarnessInvocation {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export interface HarnessExecutionResult {
  status: 'succeeded' | 'failed' | 'cancelled';
  exitCode: number | null;
  summary: string | null;
  conversationId: string | null;
}

function killProcessTree(pid: number): Promise<void> {
  return new Promise((resolve) => {
    treeKill(pid, 'SIGTERM', () => resolve());
  });
}

export function extractConversationId(record: Record<string, unknown>): string | null {
  const direct =
    record.conversationId ??
    record.conversation_id ??
    record.sessionId ??
    record.session_id ??
    record.thread_id;
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  return null;
}

export function extractTextSummary(record: Record<string, unknown>): string | null {
  for (const key of ['result', 'summary', 'text', 'content', 'message']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Shared process runner for NDJSON/JSONL harnesses (Antigravity & Codex) so child
 * spawning, stream parsing, and tree-kill cancellation never drift across drivers.
 */
export function runNdjsonHarnessProcess(
  runId: string,
  invocation: HarnessInvocation,
  onChunk: (chunk: RunStreamChunk) => void,
  signal?: AbortSignal,
): Promise<HarnessExecutionResult> {
  return new Promise((resolve) => {
    let seq = 0;
    let cancelled = false;
    let lastConversationId: string | null = null;
    let lastSummary: string | null = null;
    let stderrTail = '';

    const emitChunk = (stream: StreamChannel, text: string, parsedEvent?: Record<string, unknown>) => {
      onChunk({
        runId,
        seq: ++seq,
        stream,
        text,
        ...(parsedEvent ? { parsedEvent } : {}),
        timestamp: new Date().toISOString(),
      });
    };

    const child = spawn(invocation.command, invocation.args, {
      cwd: invocation.cwd,
      env: invocation.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const onAbort = () => {
      cancelled = true;
      if (child.pid) {
        void killProcessTree(child.pid);
      } else {
        child.kill('SIGTERM');
      }
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    const stdoutSplitter = createLineSplitter((line) => {
      const parsed = tryParseJsonRecord(line);
      if (parsed) {
        const conv = extractConversationId(parsed);
        if (conv) lastConversationId = conv;
        const summary = extractTextSummary(parsed);
        if (summary) lastSummary = summary;
        emitChunk('event', line, parsed);
      } else {
        lastSummary = line;
        emitChunk('stdout', line);
      }
    });

    const stderrSplitter = createLineSplitter((line) => {
      stderrTail = line;
      emitChunk('stderr', line);
    });

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (data: string) => stdoutSplitter.push(data));

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (data: string) => stderrSplitter.push(data));

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      emitChunk('stderr', `Failed to spawn ${invocation.command}: ${err.message}`);
      resolve({
        status: 'failed',
        exitCode: null,
        summary: `Failed to spawn ${invocation.command}: ${err.message}`,
        conversationId: lastConversationId,
      });
    });

    child.on('close', (code) => {
      stdoutSplitter.flush();
      stderrSplitter.flush();
      signal?.removeEventListener('abort', onAbort);
      if (cancelled) {
        resolve({
          status: 'cancelled',
          exitCode: code,
          summary: 'Run cancelled by operator',
          conversationId: lastConversationId,
        });
        return;
      }
      const ok = code === 0;
      resolve({
        status: ok ? 'succeeded' : 'failed',
        exitCode: code,
        summary: lastSummary ?? (ok ? 'Completed successfully' : stderrTail || `Exited with code ${code}`),
        conversationId: lastConversationId,
      });
    });
  });
}
