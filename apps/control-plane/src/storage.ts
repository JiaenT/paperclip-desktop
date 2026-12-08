import { mkdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { RunStreamChunk } from '@opc/shared';
import type { ControlPlaneConfig } from './config.js';

export interface ArtifactStorage {
  putText(key: string, body: string, contentType?: string): Promise<void>;
  getText(key: string): Promise<string | null>;
}

class LocalArtifactStorage implements ArtifactStorage {
  constructor(private readonly baseDir: string) {
    mkdirSync(this.baseDir, { recursive: true });
  }

  private resolveKeyPath(key: string): string {
    const normalized = key.replace(/^\/+/, '').replace(/\.\./g, '_');
    return path.join(this.baseDir, normalized);
  }

  async putText(key: string, body: string): Promise<void> {
    const target = this.resolveKeyPath(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body, 'utf8');
  }

  async getText(key: string): Promise<string | null> {
    try {
      return await readFile(this.resolveKeyPath(key), 'utf8');
    } catch {
      return null;
    }
  }
}

class S3ArtifactStorage implements ArtifactStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ControlPlaneConfig) {
    if (!config.storageS3Endpoint || !config.storageS3AccessKeyId || !config.storageS3SecretAccessKey) {
      throw new Error(
        'S3 storage requires OPC_STORAGE_S3_ENDPOINT, OPC_STORAGE_S3_ACCESS_KEY_ID, and OPC_STORAGE_S3_SECRET_ACCESS_KEY.',
      );
    }
    this.bucket = config.storageS3Bucket;
    this.client = new S3Client({
      endpoint: config.storageS3Endpoint,
      region: config.storageS3Region,
      forcePathStyle: config.storageS3ForcePathStyle,
      credentials: {
        accessKeyId: config.storageS3AccessKeyId,
        secretAccessKey: config.storageS3SecretAccessKey,
      },
    });
  }

  async putText(key: string, body: string, contentType = 'application/x-ndjson'): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getText(key: string): Promise<string | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      if (!response.Body) return null;
      return await response.Body.transformToString('utf8');
    } catch {
      return null;
    }
  }
}

export function createArtifactStorage(config: ControlPlaneConfig): ArtifactStorage {
  if (config.storageProvider === 's3') {
    return new S3ArtifactStorage(config);
  }
  return new LocalArtifactStorage(config.storageLocalDir);
}

/**
 * Keeps live chunks in bounded memory during execution and falls back to
 * Supabase Storage / local artifact archive once completed.
 */
export class RunLogArchiveService {
  private readonly liveChunks = new Map<string, RunStreamChunk[]>();
  private readonly maxLiveChunks = 2_000;

  constructor(private readonly storage: ArtifactStorage) {}

  appendLiveChunk(chunk: RunStreamChunk): void {
    const existing = this.liveChunks.get(chunk.runId) ?? [];
    existing.push(chunk);
    if (existing.length > this.maxLiveChunks) {
      existing.splice(0, existing.length - this.maxLiveChunks);
    }
    this.liveChunks.set(chunk.runId, existing);
  }

  async archiveRunLogs(workspaceId: string, runId: string): Promise<string | null> {
    const chunks = this.liveChunks.get(runId) ?? [];
    if (chunks.length === 0) return null;
    const key = `runs/${workspaceId}/${runId}.ndjson`;
    const body = chunks.map((chunk) => JSON.stringify(chunk)).join('\n') + '\n';
    await this.storage.putText(key, body, 'application/x-ndjson');
    return key;
  }

  async readRunLogs(runId: string, logObjectKey?: string | null): Promise<RunStreamChunk[]> {
    const inMem = this.liveChunks.get(runId);
    if (inMem && inMem.length > 0) {
      return [...inMem];
    }
    if (!logObjectKey) return [];
    const text = await this.storage.getText(logObjectKey);
    if (!text) return [];
    const parsed: RunStreamChunk[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        parsed.push(JSON.parse(line) as RunStreamChunk);
      } catch {
        // Ignore malformed log line
      }
    }
    return parsed;
  }
}
