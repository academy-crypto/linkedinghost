-- ============================================================
-- 20260104000000_keyword_profiles.sql
-- Entidade nova: KeywordProfile (prioritárias + diferenciação por conta,
-- com preset inicial sugerido por persona).
-- ============================================================

create table public.keyword_profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  priority_keywords text[] not null default '{}',
  differentiation_keywords text[] not null default '{}',
  preset text check (preset is null or char_length(preset) <= 50),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index keyword_profiles_workspace_idx on public.keyword_profiles (workspace_id);

-- Uma conta tem no máximo um perfil de keywords ativo.
create unique index keyword_profiles_one_active_ws
  on public.keyword_profiles (workspace_id)
  where is_active;

alter table public.keyword_profiles enable row level security;

create policy "keyword_profiles_select"
  on public.keyword_profiles
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "keyword_profiles_insert"
  on public.keyword_profiles
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "keyword_profiles_update"
  on public.keyword_profiles
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "keyword_profiles_delete"
  on public.keyword_profiles
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));