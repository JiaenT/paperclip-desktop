-- Optional starter seed for local or staging Supabase testing.
-- Replace owner_user_id with a real Supabase auth.users UUID when testing RLS.

with ws as (
  insert into public.opc_workspaces (id, owner_user_id, name, slug)
  values (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000001',
    'OPC Personal Studio',
    'opc-personal-studio'
  )
  on conflict (slug) do update set name = excluded.name
  returning id
)
insert into public.opc_agents (id, workspace_id, name, role, harness, model, execution_policy, system_prompt)
select
  seed.id,
  ws.id,
  seed.name,
  seed.role,
  seed.harness,
  seed.model,
  'per_turn',
  seed.system_prompt
from ws
cross join (
  values
    (
      '00000000-0000-4000-8000-000000000201'::uuid,
      'Antigravity Engineer',
      'Lead Architect & Implementer',
      'antigravity',
      null,
      'Solve engineering tasks inside the isolated workspace worktree with concise verification reports.'
    ),
    (
      '00000000-0000-4000-8000-000000000202'::uuid,
      'Codex Builder',
      'Fast Implementation Specialist',
      'codex',
      null,
      'Implement changes cleanly, run targeted tests, and summarize diffs clearly.'
    )
) as seed(id, name, role, harness, model, system_prompt)
on conflict (id) do nothing;
