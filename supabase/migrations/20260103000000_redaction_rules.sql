-- ============================================================
-- 20260103000000_redaction_rules.sql
-- Entidade nova: RedactionRule (termo proibido + substituto).
-- Usada pelo gate de validação (check `no_redaction_terms`).
-- ============================================================

create table public.redaction_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  forbidden_term text not null check (char_length(forbidden_term) between 1 and 200),
  substitute_term text not null check (char_length(substitute_term) between 1 and 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index redaction_rules_workspace_idx on public.redaction_rules (workspace_id);

alter table public.redaction_rules enable row level security;

create policy "redaction_rules_select"
  on public.redaction_rules
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "redaction_rules_insert"
  on public.redaction_rules
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "redaction_rules_update"
  on public.redaction_rules
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "redaction_rules_delete"
  on public.redaction_rules
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));