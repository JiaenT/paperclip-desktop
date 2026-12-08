import { mkdirSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RunStreamChunk } from '@opc/shared';

export function resolveDefaultRunLogDir(): string {
  return path.join(os.homedir(), '.opc', 'logs', 'runs');
}

function sanitizeRunId(runId: string): string {
  return runId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * Buffers high-frequency streaming run output in local memory and NDJSON files so
 * terminal chatter never floods Supabase Postgres across the network.
 */
export class LocalLogBuffer {
  private readonly logDir: string;
  private readonly maxMemoryChunksPerRun: number;
  private readonly memory = new Map<string, RunStreamChunk[]>();
  private readonly writeQueues = new Map<string, Promise<void>>();

  constructor(options: { logDir?: string; maxMemoryChunksPerRun?: number } = {}) {
    this.logDir = options.logDir ?? resolveDefaultRunLogDir();
    this.maxMemoryChunksPerRun = options.maxMemoryChunksPerRun ?? 2_000;
    mkdirSync(this.logDir, { recursive: true });
  }

  getFilePath(runId: string): string {
    return path.join(this.logDir, `${sanitizeRunId(runId)}.ndjson`);
  }

  append(chunk: RunStreamChunk): void {
    const list = this.memory.get(chunk.runId) ?? [];
    list.push(chunk);
    if (list.length > this.maxMemoryChunksPerRun) {
      list.splice(0, list.length - this.maxMemoryChunksPerRun);
    }
    this.memory.set(chunk.runId, list);

    const filePath = this.getFilePath(chunk.runId);
    const prev = this.writeQueues.get(chunk.runId) ?? Promise.resolve();
    const next = prev
      .then(() => appendFile(filePath, `${JSON.stringify(chunk)}\n`, 'utf8'))
      .catch(() => {
        // Keep streaming resilient even if local log append fails transiently.
      });
    this.writeQueues.set(chunk.runId, next);
  }

  async flush(runId: string): Promise<void> {
    await (this.writeQueues.get(runId) ?? Promise.resolve());
  }

  async readChunks(runId: string): Promise<RunStreamChunk[]> {
    await this.flush(runId);
    const inMem = this.memory.get(runId);
    if (inMem && inMem.length > 0) {
      return [...inMem];
    }
    try {
      const content = await readFile(this.getFilePath(runId), 'utf8');
      const chunks: RunStreamChunk[] = [];
      for (const line of content.split('\n')) {
        if (!line.trim()) continue;
        try {
          chunks.push(JSON.parse(line) as RunStreamChunk);
        } catch {
          // Ignore malformed line
        }
      }
      return chunks;
    } catch {
      return [];
    }
  }
}
