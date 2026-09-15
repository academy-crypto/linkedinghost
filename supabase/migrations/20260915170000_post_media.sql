-- ============================================================
-- MEDIA → POSTS (Bloco 2; decisão Luciano 15/09): um post pode ter
-- VÁRIAS imagens (galeria/carrossel) — precisa de tabela de junção
-- com posição, não de um campo único no content_item.
--
-- `position` define a ordem de apresentação; sem UNIQUE em
-- (post_id, position) porque o flush do outbox envia cada linha numa
-- transação REST separada — swaps intermédios falhariam. A ordem é
-- mantida pelo API da store (setPostMedia reescreve o conjunto).
--
-- ON DELETE:
--  - workspaces cascade (apagar workspace apaga tudo — padrão da base).
--  - content_items cascade (o post morre, a junção morre com ele).
--  - media_items cascade: MediaPage "Remover" tira o asset também das
--    galerias (comportamento decidido; o oposto — RESTRICT — faria o
--    delete falhar em 8 retries e ir para dead-letter sem UI de saída).
-- ============================================================

create table if not exists public.post_media (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_id      uuid not null references public.content_items (id) on delete cascade,
  media_id     uuid not null references public.media_items (id) on delete cascade,
  position     integer not null default 0 check (position >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (post_id, media_id)
);

create index if not exists post_media_workspace_idx
  on public.post_media (workspace_id);
create index if not exists post_media_post_order_idx
  on public.post_media (post_id, position);

comment on table public.post_media is
  'Junção post↔media (galeria/carrossel). position = ordem de apresentação (0-based).';

alter table public.post_media enable row level security;

drop policy if exists "post_media_members_select" on public.post_media;
create policy "post_media_members_select"
  on public.post_media for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "post_media_members_insert" on public.post_media;
create policy "post_media_members_insert"
  on public.post_media for insert
  to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "post_media_members_update" on public.post_media;
create policy "post_media_members_update"
  on public.post_media for update
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "post_media_members_delete" on public.post_media;
create policy "post_media_members_delete"
  on public.post_media for delete
  to authenticated
  using (public.is_workspace_member(workspace_id));
