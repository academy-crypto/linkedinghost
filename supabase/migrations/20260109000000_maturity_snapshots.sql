-- ============================================================
-- 20260109000000_maturity_snapshots.sql
-- Escala Ghost (roadmap de maturidade) — snapshot histórico do nível.
-- MaturitySnapshot é histórico, não se sobrescreve: permite verificar a
-- evolução da conta (docs/roadmap-maturidade-spec-v0.2.md).
-- RLS como as outras tabelas: isolamento por workspace_id.
-- ============================================================

create table public.maturity_snapshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  level text not null
    check (level in (
      'foundation', 'solid_profile', 'consistent_content',
      'topical_authority', 'top_voice_eligible'
    )),
  checks_json jsonb not null default '[]',
  -- Versão do computeMaturity que produziu este snapshot (para auditoria).
  maturity_version text not null default '0.2.0',
  self_reported_ssi integer
    check (self_reported_ssi is null or (self_reported_ssi between 0 and 100)),
  self_nomination_submitted boolean not null default false,
  computed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index maturity_snapshots_workspace_idx on public.maturity_snapshots (workspace_id);

alter table public.maturity_snapshots enable row level security;

create policy "maturity_snapshots_select"
  on public.maturity_snapshots for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "maturity_snapshots_insert"
  on public.maturity_snapshots for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "maturity_snapshots_update"
  on public.maturity_snapshots for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "maturity_snapshots_delete"
  on public.maturity_snapshots for delete to authenticated
  using (public.is_workspace_member(workspace_id));

-- self_reported_ssi é dado autorreportado do utilizador sobre si próprio:
-- segue o mesmo isolamento por workspace_id e nunca é exposto em endpoint
-- público (checklist de segurança do threat-model, secção 5).
