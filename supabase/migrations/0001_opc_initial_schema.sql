-- OPC Studio Initial Schema (Route 2: Supabase Cloud Control Plane)
-- PostgreSQL 15+ / Supabase compatible idempotent migration

create extension if not exists pgcrypto;

create table if not exists public.opc_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  name text not null,
  slug text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_opc_workspaces_owner
  on public.opc_workspaces (owner_user_id);

create table if not exists public.opc_paired_nodes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  owner_user_id uuid not null,
  name text not null,
  platform text not null,
  arch text not null,
  status text not null default 'offline' check (status in ('online', 'offline', 'busy')),
  capabilities jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_opc_paired_nodes_workspace_status
  on public.opc_paired_nodes (workspace_id, status);

create index if not exists idx_opc_paired_nodes_owner
  on public.opc_paired_nodes (owner_user_id);

create table if not exists public.opc_agents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  name text not null,
  role text not null default 'Engineer',
  harness text not null check (harness in ('codex', 'antigravity')),
  model text,
  execution_policy text not null default 'per_turn' check (execution_policy in ('per_turn')),
  system_prompt text not null default '',
  default_repo_path text,
  status text not null default 'idle' check (status in ('idle', 'running', 'paused', 'error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_opc_agents_workspace_status
  on public.opc_agents (workspace_id, status);

create table if not exists public.opc_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  agent_id uuid not null references public.opc_agents (id) on delete restrict,
  assigned_node_id uuid references public.opc_paired_nodes (id) on delete set null,
  title text not null,
  prompt text not null,
  repo_path text,
  use_worktree boolean not null default true,
  requires_approval boolean not null default false,
  status text not null default 'queued' check (
    status in ('queued', 'awaiting_approval', 'running', 'succeeded', 'failed', 'cancelled')
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_opc_tasks_workspace_status
  on public.opc_tasks (workspace_id, status);

create table if not exists public.opc_task_runs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.opc_tasks (id) on delete cascade,
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  node_id uuid references public.opc_paired_nodes (id) on delete set null,
  harness text not null check (harness in ('codex', 'antigravity')),
  worktree_path text,
  branch_name text,
  conversation_id text,
  status text not null default 'running' check (
    status in ('running', 'succeeded', 'failed', 'cancelled')
  ),
  exit_code integer,
  summary text,
  log_object_key text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists idx_opc_task_runs_workspace_status
  on public.opc_task_runs (workspace_id, status);

create index if not exists idx_opc_task_runs_task_started
  on public.opc_task_runs (task_id, started_at desc);

create table if not exists public.opc_approvals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  task_id uuid not null references public.opc_tasks (id) on delete cascade,
  title text not null,
  description text not null default '',
  action_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_opc_approvals_workspace_status
  on public.opc_approvals (workspace_id, status);

create table if not exists public.opc_artifacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.opc_workspaces (id) on delete cascade,
  run_id uuid not null references public.opc_task_runs (id) on delete cascade,
  name text not null,
  mime_type text,
  size_bytes bigint,
  storage_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_opc_artifacts_workspace_run
  on public.opc_artifacts (workspace_id, run_id);

-- Row Level Security (Defense-in-depth for Supabase direct access)
alter table public.opc_workspaces enable row level security;
alter table public.opc_paired_nodes enable row level security;
alter table public.opc_agents enable row level security;
alter table public.opc_tasks enable row level security;
alter table public.opc_task_runs enable row level security;
alter table public.opc_approvals enable row level security;
alter table public.opc_artifacts enable row level security;

drop policy if exists opc_workspaces_owner_all on public.opc_workspaces;
create policy opc_workspaces_owner_all on public.opc_workspaces
  for all
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid());

drop policy if exists opc_paired_nodes_owner_all on public.opc_paired_nodes;
create policy opc_paired_nodes_owner_all on public.opc_paired_nodes
  for all
  using (
    owner_user_id = auth.uid()
    or exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    owner_user_id = auth.uid()
    and exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

drop policy if exists opc_agents_owner_all on public.opc_agents;
create policy opc_agents_owner_all on public.opc_agents
  for all
  using (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

drop policy if exists opc_tasks_owner_all on public.opc_tasks;
create policy opc_tasks_owner_all on public.opc_tasks
  for all
  using (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

drop policy if exists opc_task_runs_owner_all on public.opc_task_runs;
create policy opc_task_runs_owner_all on public.opc_task_runs
  for all
  using (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

drop policy if exists opc_approvals_owner_all on public.opc_approvals;
create policy opc_approvals_owner_all on public.opc_approvals
  for all
  using (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

drop policy if exists opc_artifacts_owner_all on public.opc_artifacts;
create policy opc_artifacts_owner_all on public.opc_artifacts
  for all
  using (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.opc_workspaces w
      where w.id = workspace_id and w.owner_user_id = auth.uid()
    )
  );

-- Optional Supabase Storage Bucket bootstrap (run in Supabase SQL Editor if not created via Dashboard):
-- insert into storage.buckets (id, name, public)
-- values ('opc-artifacts', 'opc-artifacts', false)
-- on conflict (id) do nothing;
