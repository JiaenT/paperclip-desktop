# Paperclip Desktop (`dev.opc.paperclip`)

Native macOS desktop shell wrapping the **authentic upstream Paperclip UI** (`paperclipai/paperclip@v2026.1207.0` — 100% preserved pages, routes, sidebar, dialogs, and functionality), upgraded with the **Liquid Glass** visual layer ([`liquidglass.onemorethink.dev/docs`](https://liquidglass.onemorethink.dev/docs) / `bilalgursen/liquid-glass` WebGL2 engine), **Supabase** backend support, and a local unsigned `arm64.dmg` installer.

## What Is Preserved vs Upgraded

1. **100% Real Paperclip Functionality (`ui/`)**:
   - Upstream Paperclip pages (`121` files in `ui/src/pages/`), routes (`ui/src/App.tsx`), sidebar, inbox, agent org chart, issues, routines, skills, approvals, secrets, and properties panels remain intact.
2. **Liquid Glass Style Layer (`ui/src/components/liquid-glass/` + `ui/src/styles/liquid-glass-theme.css`)**:
   - WebGL2 refractive optics (`<GlassLayer>`, `<GlassLens>`, `useGlassCanvas`) layered into `ui/src/components/ui/button.tsx`, `ui/src/components/ui/tabs.tsx`, `ui/src/components/ui/toggle-switch.tsx`, and `ui/src/components/ToastViewport.tsx` without altering Paperclip's component APIs or behavior.
   - Light and dark themes stay synchronized via `document.documentElement.classList` (`.dark`), `data-theme`, and `<meta name="color-scheme" content="light dark" />`.
   - Terminals (`.xterm`), code editors (`.cm-editor`), `<pre>`, and `<code>` stay crisp with backdrop-filter disabled.
3. **Route 2 Cloud Server + Supabase & Local Mode (`apps/desktop/`)**:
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
