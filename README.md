# Paperclip Desktop (`dev.opc.paperclip`)

Native macOS desktop shell wrapping the **authentic upstream Paperclip UI** (`paperclipai/paperclip@v2026.1207.0` — 100% preserved original design, pages, routes, sidebar, dialogs, and functionality), with **bilingual zh-CN / en UI**, **Supabase** backend support, and a local unsigned `arm64.dmg` installer.

## Key Capabilities

1. **100% Original Paperclip UI & Functionality (`ui/`)**:
   - Upstream Paperclip visual styling, pages (`349` files in `ui/src/pages/`), routes (`ui/src/App.tsx`), sidebar, inbox, agent org chart, issues, routines, skills, approvals, secrets, and properties panels remain authentic.
   - Adds non-intrusive bilingual i18n (`跟随系统 / 简体中文 / English`) across core navigation, status chips, Dashboard, Tasks, Agents, Approvals, Projects, Goals, Routines, Artifacts, Costs, Command Palette, and Settings, synced with macOS native menus and tray.
2. **Route 2 Cloud Server + Supabase & Local Mode (`apps/desktop/`)**:
   - Embedded `127.0.0.1` HTTP + WebSocket UI proxy server (`electron/main/proxy-server.ts`) forwards `/api/*` requests and rewrites cookie domains cleanly so both local and remote Route 2 HTTPS servers work without CORS/origin issues.
   - Configurable server switcher (`electron/connect.html`) persisted at `~/.paperclip-desktop/config.json`:
     - **Route 2 Remote Mode**: Connect directly to your cloud-hosted Paperclip Server backed by Supabase Postgres & Storage.
     - **Local Mode**: Probes `http://127.0.0.1:3100/api/health` or spawns local `<node24+> <paperclipai> run` (or `paperclipai onboard --yes --no-install-service --run` on first-time setup) with optional Supabase env overrides from `~/.paperclip-desktop/supabase.env`.
   - Captures your real macOS login shell `PATH` (`$SHELL -lic 'env -0'`) to discover `node >= 24.11`, `paperclipai`, `agy` (Antigravity), and `codex` (Codex) from GUI-launched `.app` bundles.

## Supabase Configuration (Route 2 / Local Override)

See [supabase/README.md](supabase/README.md) and [supabase/.env.example](supabase/.env.example) for wiring Paperclip's `DATABASE_URL` and Supabase S3 Storage env variables to either your remote Route 2 Paperclip Server or `~/.paperclip-desktop/supabase.env`.

## Development & Packaging Commands

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dist:mac:local
```

Local unsigned DMG output:

```text
apps/desktop/release/Paperclip Desktop-0.1.0-arm64.dmg
```
