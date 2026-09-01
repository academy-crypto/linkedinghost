-- ============================================================
-- 20260905000000_media_items.sql
-- Media upload — ficheiros locais (avatar, imagens de posts,
-- comprovativos). O ficheiro é copiado para dataDir/media/ no desktop;
-- remote_url fica vazio até existir sync para Supabase Storage.
--
-- RLS igual às restantes tabelas: isolamento por workspace_id.
-- ============================================================

create table public.media_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null default 'other'
    check (kind in ('avatar', 'post_image', 'comprovativo', 'other')),
  mime text not null check (char_length(mime) between 1 and 100),
  original_name text not null check (char_length(original_name) between 1 and 300),
  size integer not null check (size >= 0),
  local_path text not null check (char_length(local_path) between 1 and 500),
  remote_url text check (remote_url is null or char_length(remote_url) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index media_items_workspace_idx on public.media_items (workspace_id);

alter table public.media_items enable row level security;

create policy "media_items_select"
  on public.media_items for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "media_items_insert"
  on public.media_items for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "media_items_update"
  on public.media_items for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "media_items_delete"
  on public.media_items for delete to authenticated
  using (public.is_workspace_member(workspace_id));
