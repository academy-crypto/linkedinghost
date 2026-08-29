-- ============================================================
-- 20260106000000_content_and_gate.sql
-- ContentItem + ContentVersion + ContentGateResult (entidade nova).
-- Invariante (RF-03 / PLR secção 3): um ContentItem só pode ser
-- marcado como ready/approved/scheduled/published depois de um
-- ContentGateResult aprovado associado. Garantido por trigger.
-- ============================================================

create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  type text not null default 'post' check (type in ('post', 'article', 'carousel')),
  status text not null default 'draft'
    check (status in ('draft', 'ready', 'approved', 'scheduled', 'published', 'rejected')),
  topic text not null check (char_length(topic) between 1 and 300),
  -- Estrutura de três atos (hook / desenvolvimento / conclusão).
  structure jsonb,
  body text not null default '',
  hashtags text[] not null default '{}',
  cta text check (cta is null or char_length(cta) <= 300),
  keywords_used text[] not null default '{}',
  story_bank_item_id uuid references public.story_bank_items (id) on delete set null,
  source text not null default 'ai_generated' check (source in ('ai_generated', 'template_offline', 'user_written')),
  ai_run_id uuid,
  last_gate_result_id uuid,
  scheduled_for timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index content_items_workspace_idx on public.content_items (workspace_id);
create index content_items_status_idx on public.content_items (status);

-- ------------------------------------------------------------
-- content_versions — histórico de edição.
-- ------------------------------------------------------------
create table public.content_versions (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  version_number integer not null default 1 check (version_number > 0),
  body text not null,
  structure jsonb,
  hashtags text[] not null default '{}',
  cta text check (cta is null or char_length(cta) <= 300),
  changed_by uuid not null references auth.users (id) on delete cascade,
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (content_item_id, version_number)
);

create index content_versions_item_idx on public.content_versions (content_item_id);

-- ------------------------------------------------------------
-- content_gate_results — resultado do gate de validação (entidade nova).
-- ------------------------------------------------------------
create table public.content_gate_results (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  status text not null check (status in ('approved', 'failed')),
  checks jsonb not null,
  failed_reasons text[] not null default '{}',
  gate_version text not null default '0.1.0',
  created_at timestamptz not null default now()
);

create index content_gate_results_item_idx on public.content_gate_results (content_item_id);

-- ------------------------------------------------------------
-- Trigger: impedir que o status saia de draft sem gate aprovado.
-- ------------------------------------------------------------
create or replace function public.content_gate_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  has_approved boolean;
begin
  if new.status in ('ready', 'approved', 'scheduled', 'published') then
    select exists (
      select 1 from public.content_gate_results r
      where r.content_item_id = new.id and r.status = 'approved'
    ) into has_approved;

    if not has_approved then
      raise exception 'content_items: cannot leave draft without an approved gate result (RF-03)';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_content_gate_guard
  before insert or update on public.content_items
  for each row
  execute function public.content_gate_guard();

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.content_items enable row level security;
alter table public.content_versions enable row level security;
alter table public.content_gate_results enable row level security;

create policy "content_items_select"
  on public.content_items
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "content_items_insert"
  on public.content_items
  for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "content_items_update"
  on public.content_items
  for update
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "content_items_delete"
  on public.content_items
  for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "content_versions_select"
  on public.content_versions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.content_items c
      where c.id = content_versions.content_item_id
        and public.is_workspace_member(c.workspace_id)
    )
  );

create policy "content_versions_insert"
  on public.content_versions
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.content_items c
      where c.id = content_versions.content_item_id
        and public.is_workspace_member(c.workspace_id)
    )
  );

create policy "content_gate_results_select"
  on public.content_gate_results
  for select
  to authenticated
  using (
    exists (
      select 1 from public.content_items c
      where c.id = content_gate_results.content_item_id
        and public.is_workspace_member(c.workspace_id)
    )
  );

create policy "content_gate_results_insert"
  on public.content_gate_results
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.content_items c
      where c.id = content_gate_results.content_item_id
        and public.is_workspace_member(c.workspace_id)
    )
  );