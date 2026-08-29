-- ============================================================
-- 20260102000000_story_bank_items.sql
-- Entidade nova: StoryBankItem + StorySuggestion (guarda de
-- idempotência persistida — PLR secção 4).
-- ============================================================

create table public.story_bank_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  context text not null check (char_length(context) between 1 and 3000),
  fact text not null check (char_length(fact) between 1 and 3000),
  number text check (number is null or char_length(number) <= 300),
  categories text[] not null default '{}'
    check (categories <@ array['learning','decision','team','failure','win','vision','brand']::text[]),
  reuse_count integer not null default 0 check (reuse_count >= 0),
  last_used_at timestamptz,
  sensitive boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index story_bank_items_workspace_idx on public.story_bank_items (workspace_id);
create index story_bank_items_categories_idx on public.story_bank_items (workspace_id, categories);

-- ------------------------------------------------------------
-- story_suggestions — guarda de idempotência "história já sugerida hoje".
-- Persistida em BD, nunca só em memória (PLR secção 4).
-- ------------------------------------------------------------
create table public.story_suggestions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  story_bank_item_id uuid not null references public.story_bank_items (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 50),
  suggested_at timestamptz not null default now(),
  unique (workspace_id, idempotency_key)
);

create index story_suggestions_workspace_idx on public.story_suggestions (workspace_id);

-- ------------------------------------------------------------
-- RLS — membro do workspace lê/escreve as suas histórias.
-- ------------------------------------------------------------
alter table public.story_bank_items enable row level security;
alter table public.story_suggestions enable row level security;

create policy "story_bank_select"
  on public.story_bank_items
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "story_bank_insert"
  on public.story_bank_items
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "story_bank_update"
  on public.story_bank_items
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "story_bank_delete"
  on public.story_bank_items
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "story_suggestions_select"
  on public.story_suggestions
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "story_suggestions_insert"
  on public.story_suggestions
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));