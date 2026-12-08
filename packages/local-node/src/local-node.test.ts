import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunStreamChunk } from '@opc/shared';
import { buildAntigravityInvocation } from './harness-antigravity.js';
import { buildCodexInvocation } from './harness-codex.js';
import { runNdjsonHarnessProcess } from './harness-runner.js';
import { detectLocalEnvironment } from './env-detector.js';
import { LocalLogBuffer } from './local-log-buffer.js';
import { captureLoginShellEnv, mergePathEntries, parseNullEnvOutput } from './shell-env.js';
import {
  captureWorktreeSummary,
  createTaskWorktree,
  removeTaskWorktree,
} from './worktree-manager.js';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('shell-env', () => {
  it('parses null-separated env -0 output and deduplicates PATH entries', () => {
    const parsed = parseNullEnvOutput('FOO=bar=baz\0EMPTY=\0PATH=/opt/homebrew/bin:/usr/bin\0');
    expect(parsed.FOO).toBe('bar=baz');
    expect(parsed.EMPTY).toBe('');
    expect(mergePathEntries('/a:/b', '/b:/c', '/a')).toBe('/a:/b:/c');
  });

  it('captures login shell environment with populated PATH', async () => {
    const env = await captureLoginShellEnv({ forceRefresh: true });
    expect(env.PATH).toBeTruthy();
    expect(env.PATH?.split(path.delimiter).length).toBeGreaterThan(2);
  });
});

describe('env-detector', () => {
  it('detects git, node, and custom/installed harnesses accurately', async () => {
    const binDir = makeTempDir('opc-mock-bins-');
    const mockCodex = path.join(binDir, 'codex');
    writeFileSync(mockCodex, '#!/bin/sh\necho "codex 0.170.0-test"\n', 'utf8');
    chmodSync(mockCodex, 0o755);

    const caps = await detectLocalEnvironment({ codex: mockCodex });
    expect(caps.git.installed).toBe(true);
    expect(caps.nodeVersion).toBeTruthy();
    expect(caps.harnesses.codex.installed).toBe(true);
    expect(caps.harnesses.codex.path).toBe(mockCodex);
    expect(caps.harnesses.codex.version).toContain('0.170.0-test');

    if (existsSync('/Users/ti.jiang/.local/bin/agy')) {
      expect(caps.harnesses.antigravity.installed).toBe(true);
      expect(caps.harnesses.antigravity.path).toContain('agy');
    }
  });
});

describe('worktree-manager', () => {
  it('creates an isolated git worktree, captures diff summary, and removes it cleanly', async () => {
    const repoDir = makeTempDir('opc-repo-');
    const wtRoot = makeTempDir('opc-worktrees-');

    await execFileAsync('git', ['init', repoDir]);
    await execFileAsync('git', ['-C', repoDir, 'config', 'user.email', 'test@opc.local']);
    await execFileAsync('git', ['-C', repoDir, 'config', 'user.name', 'OPC Test']);
    writeFileSync(path.join(repoDir, 'README.md'), '# hello\n', 'utf8');
    await execFileAsync('git', ['-C', repoDir, 'add', '.']);
    await execFileAsync('git', ['-C', repoDir, 'commit', '-m', 'init']);

    const wt = await createTaskWorktree(repoDir, 'task-1234567890', wtRoot);
    expect(existsSync(wt.worktreePath)).toBe(true);
    expect(wt.branchName).toContain('opc/task-task-1234567');

    writeFileSync(path.join(wt.worktreePath, 'README.md'), '# hello\nupdated\n', 'utf8');
    const summary = await captureWorktreeSummary(wt.worktreePath);
    expect(summary).toContain('README.md');

    await removeTaskWorktree(wt.repoRoot, wt.worktreePath);
    expect(existsSync(wt.worktreePath)).toBe(false);
  });
});

describe('harness builders & streaming runner', () => {
  it('builds Antigravity invocation with AGY_CLI_DISABLE_AUTO_UPDATE=1', () => {
    const inv = buildAntigravityInvocation({
      binaryPath: '/Users/ti.jiang/.local/bin/agy',
      cwd: '/tmp/work',
      prompt: 'Fix tests',
      systemPrompt: 'Be concise.',
      model: 'gemini-2.5-pro',
      conversationId: 'conv-42',
    });
    expect(inv.command).toBe('/Users/ti.jiang/.local/bin/agy');
    expect(inv.args).toEqual([
      '--print',
      '--output-format',
      'stream-json',
      '--mode',
      'accept-edits',
      '--model',
      'gemini-2.5-pro',
      '--resume',
      'conv-42',
      '--',
      'Be concise.\n\nFix tests',
    ]);
    expect(inv.env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('1');
  });

  it('builds Codex invocation with exec --json', () => {
    const inv = buildCodexInvocation({
      binaryPath: '/opt/homebrew/bin/codex',
      cwd: '/tmp/work',
      prompt: 'Implement route',
      model: 'gpt-5-codex',
    });
    expect(inv.command).toBe('/opt/homebrew/bin/codex');
    expect(inv.args).toEqual([
      'exec',
      '--json',
      '-C',
      '/tmp/work',
      '-m',
      'gpt-5-codex',
      '--',
      'Implement route',
    ]);
  });

  it('streams NDJSON chunks, extracts metadata, buffers locally, and supports cancellation', async () => {
    const tmpDir = makeTempDir('opc-stream-');
    const scriptPath = path.join(tmpDir, 'mock-harness.mjs');
    writeFileSync(
      scriptPath,
      [
        'console.log(JSON.stringify({ type: "init", conversationId: "conv-99" }));',
        'console.log("plain stdout line");',
        'console.error("stderr warning");',
        'console.log(JSON.stringify({ type: "final", result: "All checks green" }));',
      ].join('\n'),
      'utf8',
    );

    const chunks: RunStreamChunk[] = [];
    const logBuffer = new LocalLogBuffer({ logDir: path.join(tmpDir, 'logs') });
    const result = await runNdjsonHarnessProcess(
      'run-1',
      {
        command: process.execPath,
        args: [scriptPath],
        cwd: tmpDir,
        env: process.env,
      },
      (chunk) => {
        chunks.push(chunk);
        logBuffer.append(chunk);
      },
    );

    expect(result.status).toBe('succeeded');
    expect(result.exitCode).toBe(0);
    expect(result.conversationId).toBe('conv-99');
    expect(result.summary).toBe('All checks green');
    expect(chunks.some((c) => c.stream === 'event' && c.parsedEvent?.type === 'final')).toBe(true);
    expect(chunks.some((c) => c.stream === 'stdout' && c.text === 'plain stdout line')).toBe(true);
    expect(chunks.some((c) => c.stream === 'stderr' && c.text === 'stderr warning')).toBe(true);

    const persisted = await logBuffer.readChunks('run-1');
    expect(persisted.length).toBe(chunks.length);

    // Verify abort cancellation
    const slowScript = path.join(tmpDir, 'slow.mjs');
    writeFileSync(slowScript, 'setInterval(() => console.log("tick"), 100);', 'utf8');
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 120);
    const cancelled = await runNdjsonHarnessProcess(
      'run-cancel',
      { command: process.execPath, args: [slowScript], cwd: tmpDir, env: process.env },
      () => {},
      controller.signal,
    );
    expect(cancelled.status).toBe('cancelled');
  });
});
