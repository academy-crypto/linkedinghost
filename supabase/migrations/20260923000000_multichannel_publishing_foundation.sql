-- ============================================================
-- 20260923000000_multichannel_publishing_foundation.sql
-- Fundação multi-canal para publicação resiliente (LinkedIn, X,
-- Threads, Bluesky, Mastodon), variantes por plataforma, media
-- estendida (segmentos/alt_text/R2), chaves API de workspace e
-- heartbeats do scheduler.
--
-- 100% aditiva e idempotente; sem DROP TABLE.
-- ============================================================

-- ------------------------------------------------------------
-- A. integration_connections — expandir providers e metadados de canal
-- ------------------------------------------------------------
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'integration_connections'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\mprovider\M'
  loop
    execute format(
      'alter table public.integration_connections drop constraint if exists %I',
      v_conname
    );
  end loop;
end $$;

alter table public.integration_connections
  drop constraint if exists integration_connections_provider_check;

alter table public.integration_connections
  add constraint integration_connections_provider_check
  check (provider in ('linkedin', 'x', 'threads', 'bluesky', 'mastodon'));

alter table public.integration_connections
  add column if not exists transport text not null default 'direct',
  add column if not exists handle text,
  add column if not exists display_name text,
  add column if not exists avatar_url text,
  add column if not exists instance_url text,
  add column if not exists meta_json jsonb not null default '{}'::jsonb;

alter table public.integration_connections
  drop constraint if exists integration_connections_transport_check;

alter table public.integration_connections
  add constraint integration_connections_transport_check
  check (transport in ('direct', 'zernio'));

-- ------------------------------------------------------------
-- B. post_media — suporte a threads/segmentos, alt_text, dimensões e R2
-- ------------------------------------------------------------
alter table public.post_media
  add column if not exists segment_index integer not null default 0,
  add column if not exists alt_text text,
  add column if not exists width integer,
  add column if not exists height integer,
  add column if not exists storage_provider text not null default 'supabase',
  add column if not exists storage_key text,
  add column if not exists cover_storage_key text,
  add column if not exists video_meta_json jsonb;

alter table public.post_media
  drop constraint if exists post_media_segment_index_check;
alter table public.post_media
  add constraint post_media_segment_index_check
  check (segment_index >= 0);

alter table public.post_media
  drop constraint if exists post_media_alt_text_check;
alter table public.post_media
  add constraint post_media_alt_text_check
  check (alt_text is null or char_length(alt_text) <= 4086);

alter table public.post_media
  drop constraint if exists post_media_width_check;
alter table public.post_media
  add constraint post_media_width_check
  check (width is null or width > 0);

alter table public.post_media
  drop constraint if exists post_media_height_check;
alter table public.post_media
  add constraint post_media_height_check
  check (height is null or height > 0);

alter table public.post_media
  drop constraint if exists post_media_storage_provider_check;
alter table public.post_media
  add constraint post_media_storage_provider_check
  check (storage_provider in ('supabase', 'r2'));

-- ------------------------------------------------------------
-- C. content_variants — adaptações por plataforma de um ContentItem
-- ------------------------------------------------------------
create table if not exists public.content_variants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  platform text not null check (platform in ('linkedin', 'x', 'threads', 'bluesky', 'mastodon')),
  body text,
  options_json jsonb not null default '{}'::jsonb,
  gate_result_id uuid references public.content_gate_results (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (content_item_id, platform)
);

create index if not exists content_variants_workspace_idx
  on public.content_variants (workspace_id);

create index if not exists content_variants_item_idx
  on public.content_variants (content_item_id);

alter table public.content_variants enable row level security;

drop policy if exists "content_variants_select" on public.content_variants;
create policy "content_variants_select"
  on public.content_variants for select to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "content_variants_insert" on public.content_variants;
create policy "content_variants_insert"
  on public.content_variants for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "content_variants_update" on public.content_variants;
create policy "content_variants_update"
  on public.content_variants for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "content_variants_delete" on public.content_variants;
create policy "content_variants_delete"
  on public.content_variants for delete to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "content_variants_service_role_all" on public.content_variants;
create policy "content_variants_service_role_all"
  on public.content_variants for all to service_role
  using (true)
  with check (true);

-- ------------------------------------------------------------
-- D. publish_targets — fila/estado de publicação por canal e ligação
-- ------------------------------------------------------------
create table if not exists public.publish_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  calendar_entry_id uuid references public.calendar_entries (id) on delete set null,
  connection_id uuid not null references public.integration_connections (id) on delete cascade,
  variant_id uuid references public.content_variants (id) on delete set null,
  status text not null default 'pending'
    check (status in (
      'pending',
      'scheduled',
      'publishing',
      'processing_media',
      'published',
      'failed',
      'ambiguous',
      'canceled'
    )),
  scheduled_for timestamptz,
  next_retry_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  claim_id uuid,
  claimed_at timestamptz,
  remote_post_id text,
  remote_url text,
  checkpoint_json jsonb not null default '{}'::jsonb,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists publish_targets_status_scheduled_idx
  on public.publish_targets (status, scheduled_for);

create index if not exists publish_targets_status_retry_idx
  on public.publish_targets (status, next_retry_at);

create index if not exists publish_targets_workspace_status_idx
  on public.publish_targets (workspace_id, status);

create index if not exists publish_targets_content_item_idx
  on public.publish_targets (content_item_id);

create unique index if not exists publish_targets_calendar_connection_uidx
  on public.publish_targets (calendar_entry_id, connection_id)
  where calendar_entry_id is not null;

-- Trigger RF-05 / Content Gate: impede agendamento ou publicação de conteúdo
-- de outro workspace ou que ainda não foi aprovado.
create or replace function public.enforce_publish_target_rf05_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_valid boolean;
begin
  if new.status in ('scheduled', 'publishing') then
    select exists (
      select 1
      from public.content_items ci
      where ci.id = new.content_item_id
        and ci.workspace_id = new.workspace_id
        and ci.status in ('approved', 'scheduled', 'published')
    ) into v_valid;

    if not v_valid then
      raise exception
        'publish_targets: content_item % must belong to workspace % and have status in (approved, scheduled, published) (RF-05)',
        new.content_item_id,
        new.workspace_id;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_enforce_publish_target_rf05_guard on public.publish_targets;
create trigger trg_enforce_publish_target_rf05_guard
  before insert or update on public.publish_targets
  for each row
  execute function public.enforce_publish_target_rf05_guard();

alter table public.publish_targets enable row level security;

drop policy if exists "publish_targets_select" on public.publish_targets;
create policy "publish_targets_select"
  on public.publish_targets for select to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "publish_targets_insert" on public.publish_targets;
create policy "publish_targets_insert"
  on public.publish_targets for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "publish_targets_update" on public.publish_targets;
create policy "publish_targets_update"
  on public.publish_targets for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "publish_targets_delete" on public.publish_targets;
create policy "publish_targets_delete"
  on public.publish_targets for delete to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "publish_targets_service_role_all" on public.publish_targets;
create policy "publish_targets_service_role_all"
  on public.publish_targets for all to service_role
  using (true)
  with check (true);

-- Backfill idempotente a partir de calendar_entries existentes (LinkedIn)
insert into public.publish_targets (
  workspace_id,
  content_item_id,
  calendar_entry_id,
  connection_id,
  status,
  scheduled_for,
  attempt_count,
  error_message,
  created_at,
  updated_at
)
select
  ce.workspace_id,
  ce.content_item_id,
  ce.id,
  ic.id,
  case ce.status
    when 'draft' then 'pending'
    when 'scheduled' then
      case
        when ci.status in ('approved', 'scheduled', 'published') then 'scheduled'
        else 'pending'
      end
    when 'published' then 'published'
    when 'skipped' then 'canceled'
    else 'pending'
  end,
  ce.scheduled_for,
  coalesce(ce.publish_attempt_count, 0),
  ce.publish_error,
  ce.created_at,
  ce.updated_at
from public.calendar_entries ce
join public.content_items ci
  on ci.id = ce.content_item_id
 and ci.workspace_id = ce.workspace_id
join public.integration_connections ic
  on ic.workspace_id = ce.workspace_id
 and ic.provider = 'linkedin'
where ce.content_item_id is not null
on conflict do nothing;

-- ------------------------------------------------------------
-- E. workspace_api_keys — chaves para API/MCP por workspace
-- ------------------------------------------------------------
create table if not exists public.workspace_api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  key_hash text not null unique,
  prefix text not null check (char_length(prefix) between 1 and 32),
  scopes text[] not null default array['read']::text[]
    check (scopes <@ array['read', 'draft:write', 'schedule:write', 'publish:approved']::text[]),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists workspace_api_keys_workspace_idx
  on public.workspace_api_keys (workspace_id);

alter table public.workspace_api_keys enable row level security;

drop policy if exists "workspace_api_keys_select" on public.workspace_api_keys;
create policy "workspace_api_keys_select"
  on public.workspace_api_keys for select to authenticated
  using (public.is_workspace_approver(workspace_id));

drop policy if exists "workspace_api_keys_insert" on public.workspace_api_keys;
create policy "workspace_api_keys_insert"
  on public.workspace_api_keys for insert to authenticated
  with check (public.is_workspace_approver(workspace_id));

drop policy if exists "workspace_api_keys_update" on public.workspace_api_keys;
create policy "workspace_api_keys_update"
  on public.workspace_api_keys for update to authenticated
  using (public.is_workspace_approver(workspace_id))
  with check (public.is_workspace_approver(workspace_id));

drop policy if exists "workspace_api_keys_delete" on public.workspace_api_keys;
create policy "workspace_api_keys_delete"
  on public.workspace_api_keys for delete to authenticated
  using (public.is_workspace_approver(workspace_id));

drop policy if exists "workspace_api_keys_service_role_all" on public.workspace_api_keys;
create policy "workspace_api_keys_service_role_all"
  on public.workspace_api_keys for all to service_role
  using (true)
  with check (true);

-- ------------------------------------------------------------
-- F. scheduler_heartbeats — telemetria de saúde do scheduler
-- ------------------------------------------------------------
create table if not exists public.scheduler_heartbeats (
  worker_id text primary key,
  last_ok_at timestamptz not null,
  overdue_count integer not null default 0 check (overdue_count >= 0),
  stuck_count integer not null default 0 check (stuck_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.scheduler_heartbeats enable row level security;

drop policy if exists "scheduler_heartbeats_select_platform_admin" on public.scheduler_heartbeats;
create policy "scheduler_heartbeats_select_platform_admin"
  on public.scheduler_heartbeats for select to authenticated
  using (
    exists (
      select 1
      from public.platform_admins pa
      where pa.user_id = auth.uid()
    )
  );

drop policy if exists "scheduler_heartbeats_service_role_all" on public.scheduler_heartbeats;
create policy "scheduler_heartbeats_service_role_all"
  on public.scheduler_heartbeats for all to service_role
  using (true)
  with check (true);
