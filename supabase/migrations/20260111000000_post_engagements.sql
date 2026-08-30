-- ============================================================
-- 20260111000000_post_engagements.sql
-- Interações manuais em posts publicados (v0.3 — input manual de
-- engagement). O domínio não tem API de analytics autorizada (ADR-004),
-- por isso o utilizador regista as interações que observa no LinkedIn.
-- Pode haver várias leituras por post (recorded_at distinto).
-- RLS como as outras tabelas: isolamento por workspace_id.
-- ============================================================

create table public.post_engagements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content_item_id uuid not null,
  likes integer not null default 0 check (likes >= 0),
  comments integer not null default 0 check (comments >= 0),
  shares integer not null default 0 check (shares >= 0),
  impressions integer not null default 0 check (impressions >= 0),
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index post_engagements_workspace_idx on public.post_engagements (workspace_id);
create index post_engagements_item_idx on public.post_engagements (content_item_id);

alter table public.post_engagements enable row level security;

create policy "post_engagements_select"
  on public.post_engagements for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "post_engagements_insert"
  on public.post_engagements for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "post_engagements_update"
  on public.post_engagements for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "post_engagements_delete"
  on public.post_engagements for delete to authenticated
  using (public.is_workspace_member(workspace_id));
