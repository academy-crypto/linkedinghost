-- ============================================================
-- 20260918060000_profile_audits.sql
-- Tabela para persistência de auditorias de perfil (ProfileAudit).
-- RLS com isolamento rigoroso por workspace_id.
-- ============================================================

create table if not exists public.profile_audits (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  profile_id uuid not null,
  status text not null default 'completed'
    check (status in ('queued', 'running', 'completed', 'failed')),
  completeness_score integer not null default 0
    check (completeness_score >= 0 and completeness_score <= 100),
  strengths text[] not null default '{}',
  weaknesses text[] not null default '{}',
  opportunities text[] not null default '{}',
  recommendations text[] not null default '{}',
  ai_run_id uuid references public.ai_runs (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profile_audits_workspace_idx
  on public.profile_audits (workspace_id, created_at desc);

alter table public.profile_audits enable row level security;

create policy "profile_audits_select"
  on public.profile_audits for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "profile_audits_insert"
  on public.profile_audits for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "profile_audits_update"
  on public.profile_audits for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "profile_audits_delete"
  on public.profile_audits for delete to authenticated
  using (public.is_workspace_member(workspace_id));
