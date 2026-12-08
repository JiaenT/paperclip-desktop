# OPC Studio

macOS Desktop AI Agent Orchestrator built on the **Route 2 Hybrid Architecture**:
- **Cloud Control Plane (`apps/control-plane`)** backed by **Supabase** (PostgreSQL + RLS + S3-compatible Storage + Auth JWKS).
- **Mac Local Execution Node (`packages/local-node`)** running inside the Mac desktop shell with login-shell `PATH` injection, isolated Git worktrees, local NDJSON log buffering, and native harness drivers strictly scoped to **Codex** (`codex exec --json`) and **Antigravity** (`agy --print --output-format stream-json`).
- **Desktop App (`apps/desktop`)** built with Electron + React 19 + Tailwind CSS v4 + **Liquid Glass UI** (`https://liquidglass.onemorethink.dev/docs`), supporting local unsigned `arm64.dmg` builds out of the box.

## Architecture Invariants (Route 2)

1. **Zero database credentials in `.dmg`**: Only `apps/control-plane` connects to `DATABASE_URL` / `DATABASE_MIGRATION_URL` and Supabase Storage S3 credentials. `apps/desktop` holds only the Control Plane URL and user Auth JWT (encrypted via Electron `safeStorage` when available).
2. **Hot vs Cold Data Separation**: Streaming terminal/event chunks stay in local memory/disk (`~/.opc/logs/runs/<runId>.ndjson`) and stream over local IPC / WebSocket; completed run logs archive to Supabase Storage (`opc-artifacts`).
3. **Strict V1 Harness Scope**: Only `codex` and `antigravity` (`agy`), both operating cleanly under `per_turn` execution policy.
4. **Liquid Glass Rules**: Verbatim WebGL2 components from `bilalgursen/liquid-glass` are used exclusively on interactive controls (`GlassTabs`, `GlassButton`, `GlassActionButton`, `GlassSearch`, `GlassSelect`, `GlassDialog`, `GlassSlideToConfirm`, `Switch`, `GlassToaster`). Layout panels and high-frequency streaming consoles stay plain DOM.

## Workspace Layout

```text
├── supabase/
│   ├── migrations/0001_opc_initial_schema.sql   # Multi-tenant PostgreSQL DDL + RLS
│   ├── seed.sql                                 # Starter workspace & agents
│   └── .env.example                             # Cloud Control Plane env template
├── packages/
│   ├── shared/                                  # Domain types & Node<->Cloud WSS protocol
│   └── local-node/                              # Mac local node: shell PATH, env probe, worktrees, codex/agy
├── apps/
│   ├── control-plane/                           # Cloud API + /ws/node + /ws/live + Supabase Postgres/S3/Auth
│   └── desktop/                                 # Electron shell + Liquid Glass React UI + arm64.dmg builder
└── vitest.config.ts
```

## Quick Start (Zero-Config Local Dev Mode)

When Supabase environment variables are not configured, `apps/desktop` automatically launches an embedded local-dev Control Plane (`OPC_LOCAL_DEV=true`, in-memory pre-seeded store on `127.0.0.1:3100`) and connects the local Mac node to it immediately:

```sh
pnpm install
pnpm dev
```

## Connecting Real Supabase (Cloud Control Plane)

1. Apply database schema to your Supabase project using the Direct Postgres URL (port `5432`):
   ```sh
   cp supabase/.env.example apps/control-plane/.env
   # Fill DATABASE_MIGRATION_URL, DATABASE_URL, SUPABASE_URL, SUPABASE_JWKS_URL, and S3 Storage keys
   pnpm --filter @opc/control-plane db:migrate
   ```
2. Create a private Supabase Storage bucket named `opc-artifacts` and configure its S3 access keys in `apps/control-plane/.env`.
3. Start the Control Plane:
   ```sh
   pnpm dev:control-plane
   ```
4. In **OPC Studio → Settings & Cloud Connect**, switch from **Local Dev Mode** to **Cloud Control Plane + Supabase Auth**, enter your Control Plane URL & Supabase Project URL, and sign in via system browser (`opc://auth/callback`).

## Local Codex & Antigravity Detection

On startup, `@opc/local-node` captures your real login shell environment (`$SHELL -lic 'env -0'`) so GUI-launched `.app` instances discover Homebrew, `~/.local/bin`, `~/.npm-global/bin`, nvm/fnm/volta, etc.:
- **Antigravity (`agy`)**: Probes custom path, `PATH`, `~/.local/bin/agy`, `~/.antigravity/antigravity/bin/agy`, `~/.gemini/antigravity-cli/bin/agy`, and `~/.opc/bin/agy` with `AGY_CLI_DISABLE_AUTO_UPDATE=1`.
- **Codex (`codex`)**: Probes custom path, `PATH`, `~/.npm-global/bin/codex`, `/opt/homebrew/bin/codex`, `/usr/local/bin/codex`, `/Applications/Codex.app/Contents/Resources/codex`, and `~/.opc/bin/codex`, plus `~/.codex/auth.json` status.

## Building Local macOS `arm64.dmg` (Unsigned)

```sh
pnpm typecheck
pnpm test
pnpm dist:mac:local
```

Output DMG is generated under `apps/desktop/release/`.
