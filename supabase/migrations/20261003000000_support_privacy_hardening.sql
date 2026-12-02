-- ============================================================
-- 20261003000000_support_privacy_hardening.sql
--
-- Endurecimento integral de Suporte, Privacidade & Ciclo de Vida de Dados:
--   1. Corrige colisão de estado em `support_requests` (separa entrega de alerta
--      interno `notified`/`notification_sent_at` da resolução real `status`).
--   2. Expande categorias de pedido (`demo`, `suporte`, `faturacao`, `privacidade`),
--      adiciona `workspace_id`, `public_reply`, `user_notified_at` e limites de tamanho.
--   3. Isola `admin_notes` em `support_request_internal_notes` (só AAL2) para impedir
--      fuga de notas internas na política SELECT do requerente.
--   4. Trigger `BEFORE INSERT` SEC-02 em `support_requests` impede spoofing de
--      `email`, `status` e colunas administrativas em INSERTs diretos via PostgREST.
--   5. RPCs administrativas `admin_list_support_requests` e
--      `admin_update_support_request` com rasto obrigatório em `audit_events`.
--   6. Retenção fiscal de 5 anos (Angola) em `billing_requests` ao eliminar
--      workspaces (`on delete set null` + `workspace_name_snapshot`) e limpeza
--      de segredos associados em `vault.secrets`.
-- ============================================================

-- 1) Expandir support_requests & limites
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.support_requests'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%type%'
  loop
    execute format('alter table public.support_requests drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.support_requests
  add constraint support_requests_type_check
  check (type in ('demo', 'suporte', 'faturacao', 'privacidade'));

alter table public.support_requests
  add column if not exists workspace_id uuid references public.workspaces(id) on delete set null,
  add column if not exists notified boolean not null default false,
  add column if not exists notification_sent_at timestamptz,
  add column if not exists user_notified_at timestamptz,
  add column if not exists public_reply text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.support_requests'::regclass
      and conname = 'support_requests_name_len_check'
  ) then
    alter table public.support_requests
      add constraint support_requests_name_len_check
      check (char_length(trim(name)) between 1 and 120);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.support_requests'::regclass
      and conname = 'support_requests_message_len_check'
  ) then
    alter table public.support_requests
      add constraint support_requests_message_len_check
      check (char_length(trim(message)) between 1 and 4000);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.support_requests'::regclass
      and conname = 'support_requests_public_reply_len_check'
  ) then
    alter table public.support_requests
      add constraint support_requests_public_reply_len_check
      check (public_reply is null or char_length(public_reply) <= 4000);
  end if;
end $$;

create index if not exists support_requests_workspace_id_idx
  on public.support_requests(workspace_id);

-- Backfill P0: tickets marcados automaticamente como 'sent' na criação sem resolução real
update public.support_requests
   set status = 'pending',
       notified = true,
       notification_sent_at = coalesce(notification_sent_at, created_at)
 where status = 'sent'
   and resolved_at is null;

-- 2) Isolamento de notas internas administrativas (evita fuga via SELECT RLS)
create table if not exists public.support_request_internal_notes (
  request_id uuid primary key references public.support_requests(id) on delete cascade,
  notes text not null default '' check (char_length(notes) <= 4000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.support_request_internal_notes enable row level security;

drop policy if exists "admin_aal2_manage_support_internal_notes" on public.support_request_internal_notes;
create policy "admin_aal2_manage_support_internal_notes"
  on public.support_request_internal_notes
  for all
  to authenticated
  using (public.is_platform_admin_aal2())
  with check (public.is_platform_admin_aal2());

drop policy if exists "service_role_manage_support_internal_notes" on public.support_request_internal_notes;
create policy "service_role_manage_support_internal_notes"
  on public.support_request_internal_notes
  for all
  to service_role
  using (true)
  with check (true);

insert into public.support_request_internal_notes (request_id, notes, updated_by, updated_at)
select
  sr.id,
  left(sr.admin_notes, 4000),
  sr.resolved_by,
  coalesce(sr.resolved_at, sr.created_at, now())
from public.support_requests sr
where sr.admin_notes is not null
  and length(trim(sr.admin_notes)) > 0
on conflict (request_id) do nothing;

update public.support_requests
   set admin_notes = null
 where admin_notes is not null;

-- 3) RLS & trigger SEC-02 para impedir spoofing no INSERT direto
drop policy if exists "users_can_view_own_requests" on public.support_requests;
create policy "users_can_view_own_requests"
  on public.support_requests
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "users_can_insert_own_requests" on public.support_requests;
create policy "users_can_insert_own_requests"
  on public.support_requests
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and (workspace_id is null or public.is_workspace_member(workspace_id))
  );

create or replace function public.support_requests_enforce_defaults()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_uid uuid;
  v_email text;
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  if new.workspace_id is not null and not public.is_workspace_member(new.workspace_id) then
    raise exception 'forbidden: not a member of workspace %', new.workspace_id
      using errcode = '42501';
  end if;

  select u.email::text into v_email
  from auth.users u
  where u.id = v_uid;

  v_email := coalesce(
    nullif(trim(coalesce(auth.jwt() ->> 'email', '')), ''),
    nullif(trim(coalesce(v_email, '')), ''),
    nullif(trim(coalesce(new.email, '')), '')
  );

  if v_email is null then
    raise exception 'authenticated user email missing' using errcode = '22023';
  end if;

  new.user_id := v_uid;
  new.email := v_email;
  new.name := left(trim(coalesce(new.name, '')), 120);
  new.message := left(trim(coalesce(new.message, '')), 4000);
  new.status := 'pending';
  new.notified := false;
  new.notification_sent_at := null;
  new.user_notified_at := null;
  new.admin_notes := null;
  new.resolved_by := null;
  new.resolved_at := null;
  new.public_reply := null;

  return new;
end;
$$;

drop trigger if exists trg_support_requests_enforce_defaults on public.support_requests;
create trigger trg_support_requests_enforce_defaults
  before insert on public.support_requests
  for each row execute function public.support_requests_enforce_defaults();

-- 4) RPCs de governança administrativa de suporte + rasto audit_events
drop function if exists public.admin_list_support_requests();
create function public.admin_list_support_requests()
returns table (
  id uuid,
  user_id uuid,
  workspace_id uuid,
  workspace_name text,
  email text,
  name text,
  type text,
  message text,
  status text,
  notified boolean,
  notification_sent_at timestamptz,
  user_notified_at timestamptz,
  public_reply text,
  admin_notes text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  return query
  select
    sr.id,
    sr.user_id,
    sr.workspace_id,
    w.name as workspace_name,
    sr.email,
    sr.name,
    sr.type,
    sr.message,
    sr.status,
    sr.notified,
    sr.notification_sent_at,
    sr.user_notified_at,
    sr.public_reply,
    coalesce(notes.notes, sr.admin_notes) as admin_notes,
    sr.resolved_by,
    sr.resolved_at,
    sr.created_at
  from public.support_requests sr
  left join public.workspaces w on w.id = sr.workspace_id
  left join public.support_request_internal_notes notes on notes.request_id = sr.id
  order by sr.created_at desc;
end;
$$;

revoke all on function public.admin_list_support_requests() from public, anon;
grant execute on function public.admin_list_support_requests() to authenticated;

drop function if exists public.admin_update_support_request(uuid, text, text, text);
create function public.admin_update_support_request(
  p_id uuid,
  p_status text,
  p_admin_notes text default null,
  p_public_reply text default null
)
returns table (
  id uuid,
  user_id uuid,
  workspace_id uuid,
  workspace_name text,
  email text,
  name text,
  type text,
  message text,
  status text,
  notified boolean,
  notification_sent_at timestamptz,
  user_notified_at timestamptz,
  public_reply text,
  admin_notes text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.support_requests;
  v_clean_notes text;
  v_clean_reply text;
  v_now timestamptz := now();
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  if p_status not in ('pending', 'sent', 'archived') then
    raise exception 'invalid support status: %', p_status using errcode = '22023';
  end if;

  select * into v_existing
  from public.support_requests sr
  where sr.id = p_id
  for update;

  if not found then
    raise exception 'support request not found' using errcode = 'P0002';
  end if;

  v_clean_reply := case
    when p_public_reply is null then v_existing.public_reply
    else left(trim(p_public_reply), 4000)
  end;

  update public.support_requests sr
     set status = p_status,
         public_reply = nullif(v_clean_reply, ''),
         admin_notes = null,
         resolved_by = case when p_status = 'pending' then null else auth.uid() end,
         resolved_at = case
           when p_status = 'pending' then null
           when sr.status = p_status and sr.resolved_at is not null then sr.resolved_at
           else v_now
         end
   where sr.id = p_id;

  if p_admin_notes is not null then
    v_clean_notes := left(p_admin_notes, 4000);
    insert into public.support_request_internal_notes (request_id, notes, updated_by, updated_at)
    values (p_id, v_clean_notes, auth.uid(), v_now)
    on conflict (request_id) do update
      set notes = excluded.notes,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;
  end if;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_existing.workspace_id,
    auth.uid(),
    'support_request.updated',
    'support_request',
    p_id,
    jsonb_build_object(
      'previous_status', v_existing.status,
      'next_status', p_status,
      'type', v_existing.type,
      'has_public_reply', coalesce(length(trim(coalesce(v_clean_reply, ''))) > 0, false),
      'notes_updated', p_admin_notes is not null
    )
  );

  return query
  select
    sr.id,
    sr.user_id,
    sr.workspace_id,
    w.name as workspace_name,
    sr.email,
    sr.name,
    sr.type,
    sr.message,
    sr.status,
    sr.notified,
    sr.notification_sent_at,
    sr.user_notified_at,
    sr.public_reply,
    notes.notes as admin_notes,
    sr.resolved_by,
    sr.resolved_at,
    sr.created_at
  from public.support_requests sr
  left join public.workspaces w on w.id = sr.workspace_id
  left join public.support_request_internal_notes notes on notes.request_id = sr.id
  where sr.id = p_id;
end;
$$;

revoke all on function public.admin_update_support_request(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_support_request(uuid, text, text, text) to authenticated;

-- 5) Retenção fiscal em billing_requests & purge automático do Vault ao apagar workspace
alter table public.billing_requests
  alter column workspace_id drop not null;

alter table public.billing_requests
  add column if not exists workspace_name_snapshot text;

do $$
declare
  v_fk record;
begin
  for v_fk in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.billing_requests'::regclass
      and c.contype = 'f'
      and c.confrelid = 'public.workspaces'::regclass
  loop
    execute format('alter table public.billing_requests drop constraint %I', v_fk.conname);
  end loop;
end $$;

alter table public.billing_requests
  add constraint billing_requests_workspace_id_fkey
  foreign key (workspace_id) references public.workspaces(id) on delete set null;

create or replace function public.workspaces_cleanup_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public, vault, pg_temp
as $$
declare
  v_secret_names text[];
begin
  -- Preserva nome do workspace nos comprovativos fiscais que permanecem 5 anos (on delete set null)
  update public.billing_requests
     set workspace_name_snapshot = coalesce(workspace_name_snapshot, old.name)
   where workspace_id = old.id;

  -- Recolhe e apaga segredos OAuth/appPassword/API armazenados no Vault para este workspace
  select array_agg(distinct s_name)
    into v_secret_names
  from (
    select ic.token_ref as s_name
      from public.integration_connections ic
     where ic.workspace_id = old.id and ic.token_ref is not null
    union all
    select ic.meta_json ->> 'refreshTokenRef' as s_name
      from public.integration_connections ic
     where ic.workspace_id = old.id and ic.meta_json ? 'refreshTokenRef'
    union all
    select ic.meta_json ->> 'appPasswordRef' as s_name
      from public.integration_connections ic
     where ic.workspace_id = old.id and ic.meta_json ? 'appPasswordRef'
    union all
    select ic.meta_json ->> 'clientSecretRef' as s_name
      from public.integration_connections ic
     where ic.workspace_id = old.id and ic.meta_json ? 'clientSecretRef'
    union all
    select ic.meta_json ->> 'zernioApiKeyRef' as s_name
      from public.integration_connections ic
     where ic.workspace_id = old.id and ic.meta_json ? 'zernioApiKeyRef'
  ) refs
  where s_name is not null and length(trim(s_name)) > 0;

  begin
    delete from vault.secrets vs
     where (v_secret_names is not null and vs.name = any(v_secret_names))
        or vs.name like '%' || old.id::text;
  exception
    when undefined_table or insufficient_privilege then
      null;
  end;

  return old;
end;
$$;

drop trigger if exists trg_workspaces_cleanup_before_delete on public.workspaces;
create trigger trg_workspaces_cleanup_before_delete
  before delete on public.workspaces
  for each row execute function public.workspaces_cleanup_before_delete();
