-- ============================================================
-- 20260920200000_profiles.sql
--
-- AUDITORIA 2026-09-20 — DATA-LOSS-01. O `Profile` do domínio
-- (packages/domain/src/entities/profile.ts) — headline, about, experiência,
-- proveniência do import do Profile.csv — nunca teve tabela nem entrada no
-- mapa de sync. `store.saveProfile()` fazia só `this.profiles.set(...)` num
-- Map em memória: o perfil inteiro desaparecia no primeiro F5, incluindo
-- exactamente o texto que a auditoria de 2026-09-19 tinha acabado de proteger
-- com redação de dados confidenciais — trabalho de redação que nunca chegava
-- a persistir para valer a pena ter sido feito.
--
-- DESENHO: 1:1 com o workspace, não uma lista.
--   O `Profile` do domínio tem `id` próprio, mas esse id é regenerado a cada
--   chamada de `saveProfile` (o onboarding gera um `crypto.randomUUID()` novo
--   de cada vez que corre). Se o upsert conflitasse por `id`, cada gravação
--   criaria uma linha nova em vez de actualizar a existente — o workspace
--   ficaria com um perfil por cada onboarding/recalibração. O conflito certo é
--   o que é realmente único: `workspace_id`. Por isso a unique constraint fica
--   em `workspace_id`, não em `id`, e `packages/sync/src/sync.ts` sabe
--   especificamente que a entidade "profile" usa onConflict "workspace_id"
--   (o mesmo padrão que `credit_transaction` já usa para `client_operation_id`).
--
-- RLS: aprendido com o bug de `workspaces` (RLS-02), não repetido aqui.
--   O bug de `workspaces` era `owner_id = auth.uid()` na policy de INSERT
--   avaliada sobre uma linha proposta cujo payload não trazia `owner_id`. Este
--   caso é estruturalmente diferente: `profiles.workspace_id` aponta para um
--   workspace que já existe (é sempre criado antes, no mesmo fluxo de
--   onboarding, e o outbox processa por ordem de chegada — FIFO), e a
--   `workspace_members` do dono já foi materializada pelo trigger
--   `trg_workspace_add_owner` na transacção do INSERT de `workspaces`, que já
--   comitou antes deste segundo round-trip de rede começar. `is_workspace_member`
--   não depende de nenhum valor da linha proposta de `profiles`, ao contrário
--   do `owner_id = auth.uid()` de `workspaces`, que dependia de um campo do
--   PRÓPRIO payload que podia faltar. Mesmo assim, o teste pgTAP abaixo
--   simula literalmente o `INSERT ... ON CONFLICT (workspace_id) DO UPDATE`
--   que o SyncEngine emite, não só um INSERT directo — é essa forma exacta
--   que expôs o bug anterior.
-- ============================================================

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  linkedin_profile_url text check (linkedin_profile_url is null or char_length(linkedin_profile_url) <= 500),
  full_name text not null check (char_length(full_name) between 1 and 200),
  headline text check (headline is null or char_length(headline) <= 300),
  summary text check (summary is null or char_length(summary) <= 5000),
  industry text check (industry is null or char_length(industry) <= 200),
  location text check (location is null or char_length(location) <= 200),
  experience jsonb not null default '[]'::jsonb,
  skills text[] not null default '{}',
  languages text[] not null default '{}',
  photo_url text check (photo_url is null or char_length(photo_url) <= 2000),
  -- Proveniência do import (achado 4 da auditoria de 2026-09-19): distingue
  -- preenchimento manual de importação do Profile.csv oficial.
  profile_data_source text check (profile_data_source is null or profile_data_source in ('manual', 'csv_import')),
  profile_imported_at timestamptz,
  raw_imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Um workspace tem NO MÁXIMO um perfil. É esta constraint que dá suporte ao
-- `on conflict (workspace_id)` do SyncEngine — sem ela, o upsert falharia com
-- "there is no unique or exclusion constraint matching the ON CONFLICT
-- specification", não com 42501.
create unique index profiles_workspace_id_key on public.profiles (workspace_id);

alter table public.profiles enable row level security;

create policy "profiles_select"
  on public.profiles
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "profiles_insert"
  on public.profiles
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "profiles_update"
  on public.profiles
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "profiles_delete"
  on public.profiles
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));
