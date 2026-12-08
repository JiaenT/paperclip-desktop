import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import postgres from 'postgres';
import { loadControlPlaneConfig } from './config.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultMigrationsDir = path.resolve(__dirname, '../../../supabase/migrations');

export async function runMigrations(migrationsDir = defaultMigrationsDir): Promise<string[]> {
  const config = loadControlPlaneConfig();
  const migrationUrl = config.databaseMigrationUrl;
  if (!migrationUrl) {
    throw new Error('DATABASE_MIGRATION_URL or DATABASE_URL must be set to apply Supabase migrations.');
  }
  if (!existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const sql = postgres(migrationUrl, { max: 1, prepare: false });
  const applied: string[] = [];

  try {
    await sql.unsafe(`
      create table if not exists public._opc_schema_migrations (
        filename text primary key,
        applied_at timestamptz not null default now()
      );
    `);

    for (const file of files) {
      const already = await sql`
        select 1 from public._opc_schema_migrations where filename = ${file} limit 1
      `;
      if (already.length > 0) continue;
      const ddl = await readFile(path.join(migrationsDir, file), 'utf8');
      await sql.begin(async (tx) => {
        await tx.unsafe(ddl);
        await tx`insert into public._opc_schema_migrations (filename) values (${file})`;
      });
      applied.push(file);
    }
    return applied;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runMigrations()
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied Supabase migrations: ${applied.join(', ')}`
          : 'Supabase schema is already up to date.',
      );
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
