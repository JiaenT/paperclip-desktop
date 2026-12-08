# Connecting Real Paperclip Server to Supabase

This repository ships the **real upstream Paperclip UI** (`v2026.1207.0`) styled with **Liquid Glass UI** inside a macOS Electron app (`Paperclip Desktop`), talking to the **real `@paperclipai/server` / `paperclipai` backend**.

Because Paperclip natively supports external PostgreSQL and S3-compatible object storage, Supabase works without altering Paperclip's core server features:

## Option 1: Route 2 — Hosted Paperclip Control Plane + Supabase

1. In your Supabase project:
   - Copy your **Session Pooler** URI (`DATABASE_URL`) and **Direct Connection** URI (`DATABASE_MIGRATION_URL`).
   - Create a private Storage Bucket named `paperclip` and generate S3 access keys under **Project Settings → Storage**.
2. Deploy `paperclipai` / `@paperclipai/server` on your cloud host with `supabase/.env.example` filled out (typically with `PAPERCLIP_DEPLOYMENT_MODE=authenticated` and `PAPERCLIP_DEPLOYMENT_EXPOSURE=private` or `public`).
3. Open **Paperclip Desktop**, click the **Menu Bar Tray icon → Server Settings / Connect Cloud...**, switch to **Remote Server**, and enter your hosted server URL (e.g. `https://paperclip.yourdomain.com`).

## Option 2: Local Mac Paperclip Server + Supabase Persistence

If you run `paperclipai` locally on your Mac (`http://127.0.0.1:3100`) so agents can directly use your local `codex` / `agy` / Git workspaces while persisting state to Supabase instead of `embedded-postgres`:

1. Copy `supabase/.env.example` to `~/.paperclip-desktop/supabase.env`.
2. Fill in `DATABASE_URL`, `DATABASE_MIGRATION_URL`, and `PAPERCLIP_STORAGE_S3_*`.
3. Launch **Paperclip Desktop** — it automatically injects `~/.paperclip-desktop/supabase.env` when spawning the local `paperclipai` backend.
