import os from 'node:os';
import path from 'node:path';

export interface ControlPlaneConfig {
  port: number;
  host: string;
  localDev: boolean;
  databaseUrl: string | null;
  databaseMigrationUrl: string | null;
  databasePrepare: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supabaseJwksUrl: string | null;
  storageProvider: 's3' | 'local';
  storageLocalDir: string;
  storageS3Endpoint: string | null;
  storageS3Region: string;
  storageS3Bucket: string;
  storageS3AccessKeyId: string | null;
  storageS3SecretAccessKey: string | null;
  storageS3ForcePathStyle: boolean;
}

export function loadControlPlaneConfig(
  overrides: Partial<ControlPlaneConfig> = {},
  env: NodeJS.ProcessEnv = process.env,
): ControlPlaneConfig {
  const supabaseUrl = env.SUPABASE_URL?.trim() || null;
  const databaseUrl = env.DATABASE_URL?.trim() || null;
  const localDevEnv = env.OPC_LOCAL_DEV?.trim().toLowerCase();
  const localDev =
    localDevEnv === 'true'
      ? true
      : localDevEnv === 'false'
        ? false
        : !databaseUrl && !supabaseUrl;

  const storageProvider =
    env.OPC_STORAGE_PROVIDER?.trim().toLowerCase() === 's3' ? 's3' : 'local';

  return {
    port: Number(env.PORT) || 3100,
    host: env.HOST?.trim() || '127.0.0.1',
    localDev,
    databaseUrl,
    databaseMigrationUrl: env.DATABASE_MIGRATION_URL?.trim() || databaseUrl,
    databasePrepare: env.DATABASE_PREPARE?.trim().toLowerCase() === 'true',
    supabaseUrl,
    supabaseAnonKey: env.SUPABASE_ANON_KEY?.trim() || null,
    supabaseJwksUrl:
      env.SUPABASE_JWKS_URL?.trim() ||
      (supabaseUrl ? `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json` : null),
    storageProvider,
    storageLocalDir:
      env.OPC_ARTIFACTS_DIR?.trim() || path.join(os.homedir(), '.opc', 'artifacts'),
    storageS3Endpoint: env.OPC_STORAGE_S3_ENDPOINT?.trim() || null,
    storageS3Region: env.OPC_STORAGE_S3_REGION?.trim() || 'us-east-1',
    storageS3Bucket: env.OPC_STORAGE_S3_BUCKET?.trim() || 'opc-artifacts',
    storageS3AccessKeyId: env.OPC_STORAGE_S3_ACCESS_KEY_ID?.trim() || null,
    storageS3SecretAccessKey: env.OPC_STORAGE_S3_SECRET_ACCESS_KEY?.trim() || null,
    storageS3ForcePathStyle:
      env.OPC_STORAGE_S3_FORCE_PATH_STYLE !== undefined
        ? env.OPC_STORAGE_S3_FORCE_PATH_STYLE.trim().toLowerCase() !== 'false'
        : true,
    ...overrides,
  };
}
