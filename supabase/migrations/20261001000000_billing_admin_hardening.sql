-- ============================================================
-- 20261001000000_billing_admin_hardening.sql
-- Fecho completo de segurança, integridade financeira, Storage privado
-- `receipts`, economia unificada de Créditos de IA + tokens, e RPCs
-- canónicos entre Planos & Subscrição Executiva e Administração.
-- ============================================================

-- 1) Colunas estruturadas e constraints em `public.billing_requests`
alter table public.billing_requests
  add column if not exists request_type text not null default 'plan',
  add column if not exists booster_id text;

alter table public.billing_requests
  drop constraint if exists billing_requests_status_check;
alter table public.billing_requests
  add constraint billing_requests_status_check
  check (status in ('pending', 'approved', 'rejected', 'canceled'));

alter table public.billing_requests
  drop constraint if exists billing_requests_request_type_check;
alter table public.billing_requests
  add constraint billing_requests_request_type_check
  check (request_type in ('plan', 'booster', 'plan_and_booster'));

alter table public.billing_requests
  drop constraint if exists billing_requests_booster_id_check;
alter table public.billing_requests
  add constraint billing_requests_booster_id_check
  check (booster_id is null or booster_id in ('mini', 'pro', 'master'));

-- Backfill determinístico de linhas históricas com booster em `notes`
update public.billing_requests
   set booster_id = case
         when coalesce(notes, '') ~* '(\+200[.,]?000([^0-9]|$)|pack\s*master)' then 'master'
         when coalesce(notes, '') ~* '(\+75[.,]?000([^0-9]|$)|pack\s*pro)' then 'pro'
         when coalesce(notes, '') ~* '(\+25[.,]?000([^0-9]|$)|pack\s*mini)' then 'mini'
         else booster_id
       end,
       request_type = case
         when lower(trim(coalesce(plan, ''))) = 'free'
              and (
                coalesce(notes, '') ~* '(\+(25|75|200)[.,]?000([^0-9]|$)|pack\s*(mini|pro|master)|booster)'
                or booster_id is not null
              )
           then 'booster'
         when coalesce(notes, '') ~* '(\+(25|75|200)[.,]?000([^0-9]|$)|pack\s*(mini|pro|master))'
              or booster_id is not null
           then 'plan_and_booster'
         else coalesce(nullif(request_type, ''), 'plan')
       end
 where request_type = 'plan'
   and (
     booster_id is not null
     or coalesce(notes, '') ~* '(\+(25|75|200)[.,]?000([^0-9]|$)|pack\s*(mini|pro|master)|booster)'
   );

-- Garantir unicidade de `payment_ref` (deduplica histórico eventual antes do índice)
do $$
declare
  v_dup record;
  v_idx integer;
begin
  for v_dup in
    select id,
           payment_ref,
           row_number() over (partition by payment_ref order by created_at asc, id asc) as rn
    from public.billing_requests
    where payment_ref is not null
  loop
    if v_dup.rn > 1 then
      update public.billing_requests
         set payment_ref = left(v_dup.payment_ref, 48) || '-' || left(v_dup.id::text, 6)
       where id = v_dup.id;
    end if;
  end loop;
end $$;

create unique index if not exists idx_billing_requests_payment_ref_unique
  on public.billing_requests (payment_ref);

-- Constraints defensivas para novos comprovativos (NOT VALID preserva histórico antigo)
alter table public.billing_requests
  drop constraint if exists billing_requests_receipt_url_https_check;
alter table public.billing_requests
  add constraint billing_requests_receipt_url_https_check
  check (receipt_url is null or receipt_url = '' or receipt_url ~* '^https://') not valid;

alter table public.billing_requests
  drop constraint if exists billing_requests_receipt_path_scoped_check;
alter table public.billing_requests
  add constraint billing_requests_receipt_path_scoped_check
  check (
    receipt_storage_path is null
    or receipt_storage_path = ''
    or receipt_storage_path like (workspace_id::text || '/%')
  ) not valid;

-- 2) Fecho de RLS em `public.billing_requests`
drop policy if exists "billing_requests_delete" on public.billing_requests;
drop policy if exists "billing_requests_update" on public.billing_requests;
drop policy if exists "billing_requests_insert" on public.billing_requests;
create policy "billing_requests_insert"
  on public.billing_requests for insert to authenticated
  with check (
    public.is_workspace_owner(workspace_id)
    and status = 'pending'
    and decided_by is null
    and decided_at is null
    and rejection_reason is null
    and requested_by = auth.uid()
  );

-- Garantir integridade em INSERT direto + anti-spoof de `requested_by`
create or replace function public.set_billing_request_requested_by()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), auth.role(), '');
  v_open_pending integer := 0;
  v_enabled_methods jsonb;
begin
  if v_role <> 'service_role' then
    new.requested_by := auth.uid();
    new.status := 'pending';
    new.decided_by := null;
    new.decided_at := null;
    new.rejection_reason := null;

    select count(*)::integer into v_open_pending
    from public.billing_requests
    where workspace_id = new.workspace_id
      and status = 'pending';

    if v_open_pending >= 3 then
      raise exception 'limite de pedidos pendentes atingido (máximo 3 por workspace)'
        using errcode = '22023';
    end if;

    select enabled_payment_methods into v_enabled_methods
    from public.platform_settings
    where id = 1;

    if jsonb_typeof(v_enabled_methods) = 'array'
       and jsonb_array_length(v_enabled_methods) > 0
       and not exists (
         select 1
         from jsonb_array_elements_text(v_enabled_methods) m(val)
         where m.val = new.payment_method
       ) then
      raise exception 'método de pagamento desativado pela plataforma: %', new.payment_method
        using errcode = '22023';
    end if;
  end if;

  if nullif(trim(coalesce(new.receipt_url, '')), '') is null then
    new.receipt_url := null;
  elsif trim(new.receipt_url) !~* '^https://' then
    raise exception 'receipt_url deve começar por https://'
      using errcode = '22023';
  else
    new.receipt_url := trim(new.receipt_url);
  end if;

  if nullif(trim(coalesce(new.receipt_storage_path, '')), '') is null then
    new.receipt_storage_path := null;
  elsif trim(new.receipt_storage_path) not like (new.workspace_id::text || '/%') then
    raise exception 'receipt_storage_path fora do workspace autorizado'
      using errcode = '42501';
  else
    new.receipt_storage_path := trim(new.receipt_storage_path);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_billing_requests_set_requested_by on public.billing_requests;
create trigger trg_billing_requests_set_requested_by
  before insert on public.billing_requests
  for each row
  execute function public.set_billing_request_requested_by();

-- Imutabilidade de campos financeiros e monotonicidade de decisões em UPDATE
create or replace function public.guard_billing_requests_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.workspace_id is distinct from old.workspace_id
     or new.plan is distinct from old.plan
     or new.request_type is distinct from old.request_type
     or new.booster_id is distinct from old.booster_id
     or new.billing_cycle is distinct from old.billing_cycle
     or new.amount_kz is distinct from old.amount_kz
     or new.payment_method is distinct from old.payment_method
     or new.payment_ref is distinct from old.payment_ref
     or new.requested_by is distinct from old.requested_by then
    raise exception 'campos financeiros e de autoria de billing_requests são imutáveis'
      using errcode = '42501';
  end if;

  if old.status <> 'pending' and new.status is distinct from old.status then
    raise exception 'transição inválida: pedido já finalizado (% -> %)', old.status, new.status
      using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_billing_requests_immutable on public.billing_requests;
create trigger trg_guard_billing_requests_immutable
  before update on public.billing_requests
  for each row
  execute function public.guard_billing_requests_immutable();

-- 3) Fecho de bypass de quota no INSERT de `public.workspaces`
create or replace function public.init_workspace_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), auth.role(), '');
  v_default_tokens integer := 100000;
begin
  if v_role = 'service_role' or public.is_platform_admin_aal2() then
    return new;
  end if;

  select coalesce(default_monthly_tokens, 100000) into v_default_tokens
  from public.platform_settings
  where id = 1;

  new.ai_quota_monthly_tokens := greatest(1000, coalesce(v_default_tokens, 100000));
  new.ai_quota_used_tokens := 0;
  return new;
end;
$$;

drop trigger if exists trg_init_workspace_sensitive_columns on public.workspaces;
create trigger trg_init_workspace_sensitive_columns
  before insert on public.workspaces
  for each row
  execute function public.init_workspace_sensitive_columns();

-- 4) Bucket privado `receipts` para comprovativos (owner + platform admin AAL2)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts',
  'receipts',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "receipts_workspace_scoped" on storage.objects;
create policy "receipts_workspace_scoped"
  on storage.objects as restrictive
  for all
  to authenticated
  using (
    bucket_id <> 'receipts'
    or (
      public.media_workspace_id(name) is not null
      and (
        public.is_workspace_owner(public.media_workspace_id(name))
        or public.is_platform_admin_aal2()
      )
    )
  )
  with check (
    bucket_id <> 'receipts'
    or (
      public.media_workspace_id(name) is not null
      and public.is_workspace_owner(public.media_workspace_id(name))
    )
  );

drop policy if exists "receipts_owner_insert" on storage.objects;
create policy "receipts_owner_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'receipts'
    and public.media_workspace_id(name) is not null
    and public.is_workspace_owner(public.media_workspace_id(name))
  );

drop policy if exists "receipts_owner_or_admin_select" on storage.objects;
create policy "receipts_owner_or_admin_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'receipts'
    and public.media_workspace_id(name) is not null
    and (
      public.is_workspace_owner(public.media_workspace_id(name))
      or public.is_platform_admin_aal2()
    )
  );

-- 5) Helpers de catálogo único em SQL (créditos, tokens e preços KZ)
create or replace function public.plan_base_credits(p_plan text)
returns integer
language sql
immutable
as $$
  select case lower(trim(coalesce(p_plan, 'free')))
    when 'bronze' then 50
    when 'silver' then 200
    when 'gold' then 500
    when 'platinum' then 999999
    else 10
  end;
$$;

create or replace function public.plan_monthly_tokens(p_plan text)
returns integer
language sql
immutable
as $$
  select case lower(trim(coalesce(p_plan, 'free')))
    when 'bronze' then 250000
    when 'silver' then 1000000
    when 'gold' then 2500000
    when 'platinum' then 100000000
    else 100000
  end;
$$;

create or replace function public.resolve_workspace_active_plan(p_workspace_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (
      select br.plan
      from public.billing_requests br
      where br.workspace_id = p_workspace_id
        and br.status = 'approved'
        and coalesce(br.request_type, 'plan') <> 'booster'
        and not (
          lower(trim(coalesce(br.plan, ''))) = 'free'
          and br.booster_id is not null
        )
      order by coalesce(br.decided_at, br.created_at) desc
      limit 1
    ),
    (
      select s.plan
      from public.subscriptions s
      where s.workspace_id = p_workspace_id
        and s.status = 'active'
      order by s.created_at desc
      limit 1
    ),
    'free'
  );
$$;

revoke all on function public.resolve_workspace_active_plan(uuid) from public, anon;
grant execute on function public.resolve_workspace_active_plan(uuid) to authenticated, service_role;

-- 6) RPCs públicas / workspace para configuração, resumo, submissão e cancelamento
create or replace function public.get_public_billing_config()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.platform_settings;
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into v_row from public.platform_settings where id = 1;

  return jsonb_build_object(
    'annual_discount_pct', coalesce(v_row.annual_discount_pct, 20),
    'enabled_payment_methods', coalesce(
      v_row.enabled_payment_methods,
      '["transferencia","multicaixa_express","unitel_money","referencia"]'::jsonb
    ),
    'default_monthly_tokens', coalesce(v_row.default_monthly_tokens, 100000)
  );
end;
$$;

revoke all on function public.get_public_billing_config() from public, anon;
grant execute on function public.get_public_billing_config() to authenticated;

create or replace function public.get_workspace_billing_summary(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_active_plan text;
  v_plan_credits integer;
  v_tx_sum integer := 0;
  v_balance integer := 0;
  v_ws public.workspaces;
  v_period_end timestamptz;
begin
  if not public.is_workspace_member(p_workspace_id) then
    raise exception 'forbidden: not a workspace member' using errcode = '42501';
  end if;

  select * into v_ws from public.workspaces where id = p_workspace_id;
  if not found then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;

  v_active_plan := public.resolve_workspace_active_plan(p_workspace_id);
  v_plan_credits := public.plan_base_credits(v_active_plan);

  select coalesce(sum(amount), 0)::integer into v_tx_sum
  from public.credit_transactions
  where workspace_id = p_workspace_id;

  v_balance := greatest(0, v_plan_credits + v_tx_sum);

  select s.current_period_end into v_period_end
  from public.subscriptions s
  where s.workspace_id = p_workspace_id
    and s.status = 'active'
  order by s.created_at desc
  limit 1;

  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'active_plan', v_active_plan,
    'plan_credits', v_plan_credits,
    'credit_balance', v_balance,
    'monthly_tokens', v_ws.ai_quota_monthly_tokens,
    'used_tokens', v_ws.ai_quota_used_tokens,
    'current_period_end', v_period_end,
    'can_manage_billing', public.is_workspace_owner(p_workspace_id)
  );
end;
$$;

revoke all on function public.get_workspace_billing_summary(uuid) from public, anon;
grant execute on function public.get_workspace_billing_summary(uuid) to authenticated;

create or replace function public.submit_billing_request(
  p_workspace_id uuid,
  p_request_type text,
  p_plan text,
  p_billing_cycle text,
  p_booster_id text default null,
  p_payment_method text default 'transferencia',
  p_payment_ref text default null,
  p_receipt_url text default null,
  p_receipt_storage_path text default null,
  p_notes text default null
)
returns public.billing_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req_type text := lower(trim(coalesce(p_request_type, 'plan')));
  v_plan text := lower(trim(coalesce(p_plan, 'free')));
  v_cycle text := lower(trim(coalesce(p_billing_cycle, 'monthly')));
  v_booster text := nullif(lower(trim(coalesce(p_booster_id, ''))), '');
  v_method text := lower(trim(coalesce(p_payment_method, '')));
  v_ref text := nullif(trim(coalesce(p_payment_ref, '')), '');
  v_receipt_url text := nullif(trim(coalesce(p_receipt_url, '')), '');
  v_storage_path text := nullif(trim(coalesce(p_receipt_storage_path, '')), '');
  v_notes text := nullif(left(trim(coalesce(p_notes, '')), 2000), '');
  v_discount_pct integer := 20;
  v_plan_monthly integer := 0;
  v_plan_total integer := 0;
  v_booster_price integer := 0;
  v_expected_kz integer := 0;
  v_active_plan text := 'free';
  v_enabled_methods jsonb;
  v_open_pending integer := 0;
  v_inserted public.billing_requests;
begin
  if not public.is_workspace_owner(p_workspace_id) then
    raise exception 'forbidden: only the workspace owner can manage billing'
      using errcode = '42501';
  end if;

  if v_req_type not in ('plan', 'booster', 'plan_and_booster') then
    raise exception 'invalid request_type: %', v_req_type using errcode = '22023';
  end if;

  if v_cycle not in ('monthly', 'annual') then
    raise exception 'invalid billing_cycle: %', v_cycle using errcode = '22023';
  end if;

  if v_req_type in ('plan', 'plan_and_booster') and v_plan not in ('bronze', 'silver', 'gold', 'platinum') then
    raise exception 'select a paid plan for subscription upgrade' using errcode = '22023';
  end if;

  if v_req_type in ('booster', 'plan_and_booster') and (v_booster is null or v_booster not in ('mini', 'pro', 'master')) then
    raise exception 'valid booster_id is required' using errcode = '22023';
  end if;

  if v_req_type = 'plan' then
    v_booster := null;
  elsif v_req_type = 'booster' then
    v_active_plan := public.resolve_workspace_active_plan(p_workspace_id);
    v_plan := v_active_plan;
  end if;

  select coalesce(annual_discount_pct, 20), enabled_payment_methods
    into v_discount_pct, v_enabled_methods
  from public.platform_settings
  where id = 1;

  v_discount_pct := greatest(0, least(80, coalesce(v_discount_pct, 20)));

  if jsonb_typeof(v_enabled_methods) = 'array'
     and jsonb_array_length(v_enabled_methods) > 0
     and not exists (
       select 1
       from jsonb_array_elements_text(v_enabled_methods) m(val)
       where m.val = v_method
     ) then
    raise exception 'método de pagamento indisponível: %', v_method
      using errcode = '22023';
  end if;

  select count(*)::integer into v_open_pending
  from public.billing_requests
  where workspace_id = p_workspace_id
    and status = 'pending';

  if v_open_pending >= 3 then
    raise exception 'limite de pedidos pendentes atingido (máximo 3 por workspace)'
      using errcode = '22023';
  end if;

  if v_receipt_url is not null and v_receipt_url !~* '^https://' then
    raise exception 'receipt_url deve começar por https://'
      using errcode = '22023';
  end if;

  if v_storage_path is not null and v_storage_path not like (p_workspace_id::text || '/%') then
    raise exception 'receipt_storage_path inválido para o workspace'
      using errcode = '42501';
  end if;

  if v_receipt_url is null and v_storage_path is null then
    raise exception 'anexa o comprovativo (ficheiro ou URL https://) antes de submeter'
      using errcode = '22023';
  end if;

  if v_req_type in ('plan', 'plan_and_booster') then
    v_plan_monthly := case v_plan
      when 'bronze' then 4900
      when 'silver' then 9900
      when 'gold' then 19900
      when 'platinum' then 49900
      else 0
    end;
    if v_cycle = 'annual' then
      v_plan_total := round(v_plan_monthly * (100 - v_discount_pct) / 100.0)::integer * 12;
    else
      v_plan_total := v_plan_monthly;
    end if;
  end if;

  if v_req_type in ('booster', 'plan_and_booster') then
    v_booster_price := case v_booster
      when 'mini' then 4900
      when 'pro' then 9900
      when 'master' then 19900
      else 0
    end;
  end if;

  v_expected_kz := v_plan_total + v_booster_price;

  if v_ref is null then
    v_ref := 'GP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  end if;

  insert into public.billing_requests (
    workspace_id,
    request_type,
    plan,
    billing_cycle,
    booster_id,
    payment_method,
    payment_ref,
    amount_kz,
    status,
    receipt_url,
    receipt_storage_path,
    notes,
    requested_by
  ) values (
    p_workspace_id,
    v_req_type,
    v_plan,
    v_cycle,
    v_booster,
    v_method,
    left(v_ref, 60),
    v_expected_kz,
    'pending',
    v_receipt_url,
    v_storage_path,
    v_notes,
    auth.uid()
  )
  returning * into v_inserted;

  return v_inserted;
end;
$$;

revoke all on function public.submit_billing_request(uuid, text, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.submit_billing_request(uuid, text, text, text, text, text, text, text, text, text) to authenticated;

create or replace function public.cancel_billing_request(p_request_id uuid)
returns public.billing_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.billing_requests;
begin
  select * into v_req
  from public.billing_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'billing_request not found' using errcode = 'P0002';
  end if;

  if not public.is_workspace_owner(v_req.workspace_id) then
    raise exception 'forbidden: only workspace owner can cancel pending billing request'
      using errcode = '42501';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'billing_request is already %', v_req.status
      using errcode = '22023';
  end if;

  update public.billing_requests
     set status = 'canceled',
         updated_at = now()
   where id = p_request_id
  returning * into v_req;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.workspace_id,
    auth.uid(),
    'billing_request.canceled',
    'billing_request',
    v_req.id,
    jsonb_build_object(
      'request_type', v_req.request_type,
      'plan', v_req.plan,
      'booster_id', v_req.booster_id,
      'payment_ref', v_req.payment_ref
    )
  );

  return v_req;
end;
$$;

revoke all on function public.cancel_billing_request(uuid) from public, anon;
grant execute on function public.cancel_billing_request(uuid) to authenticated;

-- 7) Substituir decide_billing_request: zero regex de `notes`, zero downgrade em booster-only,
--    créditos unificados + teto de tokens alinhado + período de subscrição preenchido.
create or replace function public.decide_billing_request(
  p_request_id uuid,
  p_status text,
  p_rejection_reason text default null
)
returns public.billing_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.billing_requests;
  v_reason text;
  v_booster_credits integer := 0;
  v_booster_tokens integer := 0;
  v_plan_tokens integer := 100000;
  v_sub_id uuid;
  v_period_end timestamptz;
  v_active_plan text;
  v_plan_credits integer := 10;
  v_tx_sum integer := 0;
  v_balance_after integer := 0;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'invalid decision status: %', coalesce(p_status, '<null>')
      using errcode = '22023';
  end if;

  v_reason := nullif(trim(coalesce(p_rejection_reason, '')), '');
  if p_status = 'rejected' and v_reason is null then
    raise exception 'rejection_reason is required when rejecting a billing request'
      using errcode = '22023';
  end if;

  select * into v_req
  from public.billing_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'billing_request not found'
      using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'billing_request is already %', v_req.status
      using errcode = '22023';
  end if;

  update public.billing_requests
     set status = p_status,
         decided_by = auth.uid(),
         decided_at = now(),
         rejection_reason = case when p_status = 'rejected' then v_reason else null end,
         updated_at = now()
   where id = p_request_id
  returning * into v_req;

  if p_status = 'approved' then
    -- A) Atualização de subscrição + teto de tokens + reset mensal apenas para pedidos de plano
    if coalesce(v_req.request_type, 'plan') in ('plan', 'plan_and_booster') then
      v_period_end := now() + (
        case when v_req.billing_cycle = 'annual' then interval '1 year' else interval '1 month' end
      );

      select id into v_sub_id
      from public.subscriptions
      where workspace_id = v_req.workspace_id
      order by created_at desc
      limit 1;

      if v_sub_id is not null then
        update public.subscriptions
           set plan = v_req.plan,
               status = 'active',
               provider_ref = v_req.payment_ref,
               current_period_start = now(),
               current_period_end = v_period_end,
               updated_at = now()
         where id = v_sub_id;
      else
        insert into public.subscriptions (
          workspace_id,
          plan,
          status,
          provider_ref,
          current_period_start,
          current_period_end
        ) values (
          v_req.workspace_id,
          v_req.plan,
          'active',
          v_req.payment_ref,
          now(),
          v_period_end
        );
      end if;

      v_plan_tokens := public.plan_monthly_tokens(v_req.plan);
      update public.workspaces
         set ai_quota_monthly_tokens = greatest(ai_quota_monthly_tokens, v_plan_tokens),
             ai_quota_used_tokens = 0,
             updated_at = now()
       where id = v_req.workspace_id;
    end if;

    -- B) Recarga estruturada de Créditos de IA + tokens quando `booster_id` válido
    if coalesce(v_req.request_type, 'plan') in ('booster', 'plan_and_booster')
       and v_req.booster_id is not null then
      case v_req.booster_id
        when 'mini' then v_booster_credits := 25; v_booster_tokens := 25000;
        when 'pro' then v_booster_credits := 75; v_booster_tokens := 75000;
        when 'master' then v_booster_credits := 200; v_booster_tokens := 200000;
        else v_booster_credits := 0; v_booster_tokens := 0;
      end case;

      if v_booster_credits > 0 then
        perform pg_advisory_xact_lock(hashtext('credit_balance_' || v_req.workspace_id::text));

        if not exists (
          select 1
          from public.credit_transactions
          where workspace_id = v_req.workspace_id
            and client_operation_id = v_req.id
        ) then
          v_active_plan := public.resolve_workspace_active_plan(v_req.workspace_id);
          v_plan_credits := public.plan_base_credits(v_active_plan);

          select coalesce(sum(amount), 0)::integer into v_tx_sum
          from public.credit_transactions
          where workspace_id = v_req.workspace_id;

          v_balance_after := greatest(0, v_plan_credits + v_tx_sum + v_booster_credits);

          insert into public.credit_transactions (
            workspace_id,
            user_id,
            amount,
            balance_after,
            reason,
            client_operation_id,
            created_at
          ) values (
            v_req.workspace_id,
            auth.uid(),
            v_booster_credits,
            v_balance_after,
            format('Recarga Booster (%s · Ref. %s)', initcap(v_req.booster_id), v_req.payment_ref),
            v_req.id,
            now()
          );

          update public.workspaces
             set ai_quota_monthly_tokens = ai_quota_monthly_tokens + v_booster_tokens,
                 updated_at = now()
           where id = v_req.workspace_id;
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    v_req.workspace_id,
    auth.uid(),
    'billing_request.' || p_status,
    'billing_request',
    v_req.id,
    jsonb_build_object(
      'request_type', v_req.request_type,
      'plan', v_req.plan,
      'booster_id', v_req.booster_id,
      'billing_cycle', v_req.billing_cycle,
      'amount_kz', v_req.amount_kz,
      'payment_method', v_req.payment_method,
      'payment_ref', v_req.payment_ref,
      'booster_credits', v_booster_credits,
      'booster_tokens', v_booster_tokens,
      'rejection_reason', v_req.rejection_reason
    )
  );

  return v_req;
end;
$$;

-- 8) Corrigir derivação de plano ativo nas funções de créditos & overview do Admin
create or replace function public.deduct_workspace_credits(
  p_workspace_id uuid,
  p_amount integer,
  p_reason text,
  p_client_operation_id uuid default null,
  p_user_id uuid default null
)
returns public.credit_transactions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.credit_transactions;
  v_new_tx public.credit_transactions;
  v_active_plan text;
  v_plan_credits integer;
  v_total_transactions integer;
  v_current_balance integer;
  v_balance_after integer;
  v_caller_uid uuid := auth.uid();
  v_effective_user_id uuid;
begin
  if current_user <> 'service_role' and v_caller_uid is not null then
    if not public.is_workspace_member(p_workspace_id) then
      raise exception 'forbidden: not a member of workspace %', p_workspace_id
        using errcode = '42501';
    end if;
    v_effective_user_id := v_caller_uid;
  else
    v_effective_user_id := coalesce(p_user_id, v_caller_uid);
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'amount deve ser positivo';
  end if;

  perform pg_advisory_xact_lock(hashtext('credit_balance_' || p_workspace_id::text));

  if p_client_operation_id is not null then
    select * into v_existing
    from public.credit_transactions
    where workspace_id = p_workspace_id
      and client_operation_id = p_client_operation_id;

    if found then
      return v_existing;
    end if;
  end if;

  v_active_plan := public.resolve_workspace_active_plan(p_workspace_id);
  v_plan_credits := public.plan_base_credits(v_active_plan);

  select coalesce(sum(amount), 0) into v_total_transactions
  from public.credit_transactions
  where workspace_id = p_workspace_id;

  v_current_balance := v_plan_credits + v_total_transactions;
  v_balance_after := v_current_balance - p_amount;

  if v_balance_after < 0 then
    raise exception 'Créditos insuficientes (saldo atual: %, pedido: %)', v_current_balance, p_amount;
  end if;

  insert into public.credit_transactions (
    workspace_id,
    user_id,
    amount,
    balance_after,
    reason,
    client_operation_id,
    created_at
  ) values (
    p_workspace_id,
    v_effective_user_id,
    -p_amount,
    v_balance_after,
    p_reason,
    p_client_operation_id,
    now()
  )
  returning * into v_new_tx;

  return v_new_tx;
end;
$$;

create or replace function public.admin_list_workspaces_overview()
returns table (
  id uuid,
  name text,
  persona text,
  owner_id uuid,
  ai_quota_monthly_tokens integer,
  ai_quota_used_tokens integer,
  created_at timestamptz,
  active_plan text,
  member_count integer,
  pending_billing_count integer,
  credit_balance integer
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
    w.id,
    w.name::text,
    w.persona::text,
    w.owner_id,
    w.ai_quota_monthly_tokens::integer,
    w.ai_quota_used_tokens::integer,
    w.created_at,
    plan_info.effective_plan::text as active_plan,
    coalesce(mem.cnt, 0)::integer as member_count,
    coalesce(bill.cnt, 0)::integer as pending_billing_count,
    greatest(
      0,
      public.plan_base_credits(plan_info.effective_plan) + coalesce(cred.tx_sum, 0)
    )::integer as credit_balance
  from public.workspaces w
  cross join lateral (
    select public.resolve_workspace_active_plan(w.id) as effective_plan
  ) plan_info
  left join lateral (
    select count(*)::integer as cnt
    from public.workspace_members wm
    where wm.workspace_id = w.id
  ) mem on true
  left join lateral (
    select count(*)::integer as cnt
    from public.billing_requests br
    where br.workspace_id = w.id
      and br.status = 'pending'
  ) bill on true
  left join lateral (
    select coalesce(sum(ct.amount), 0)::integer as tx_sum
    from public.credit_transactions ct
    where ct.workspace_id = w.id
  ) cred on true
  order by w.created_at desc;
end;
$$;

revoke all on function public.admin_list_workspaces_overview() from public, anon;
grant execute on function public.admin_list_workspaces_overview() to authenticated;

drop function if exists public.admin_adjust_workspace_quota(uuid, integer, integer, text);
create or replace function public.admin_adjust_workspace_quota(
  p_workspace_id uuid,
  p_monthly_tokens integer default null,
  p_credit_delta integer default 0,
  p_reason text default '',
  p_client_operation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reason text;
  v_ws public.workspaces;
  v_active_plan text := 'free';
  v_plan_credits integer := 10;
  v_total_transactions integer := 0;
  v_current_balance integer := 0;
  v_balance_after integer := 0;
  v_new_monthly integer;
begin
  if not public.is_platform_admin_aal2() then
    raise exception 'forbidden: platform admin with MFA (aal2) required'
      using errcode = '42501';
  end if;

  v_reason := nullif(trim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'reason is required' using errcode = '22023';
  end if;

  select * into v_ws
  from public.workspaces
  where id = p_workspace_id
  for update;

  if not found then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;

  v_new_monthly := v_ws.ai_quota_monthly_tokens;
  if p_monthly_tokens is not null then
    if p_monthly_tokens < 0 then
      raise exception 'monthly_tokens must be >= 0' using errcode = '22023';
    end if;

    update public.workspaces
       set ai_quota_monthly_tokens = p_monthly_tokens,
           updated_at = now()
     where id = p_workspace_id;

    v_new_monthly := p_monthly_tokens;
  end if;

  if coalesce(p_credit_delta, 0) <> 0 then
    perform pg_advisory_xact_lock(hashtext('credit_balance_' || p_workspace_id::text));

    if p_client_operation_id is not null and exists (
      select 1
      from public.credit_transactions
      where workspace_id = p_workspace_id
        and client_operation_id = p_client_operation_id
    ) then
      select balance_after into v_balance_after
      from public.credit_transactions
      where workspace_id = p_workspace_id
        and client_operation_id = p_client_operation_id;
    else
      v_active_plan := public.resolve_workspace_active_plan(p_workspace_id);
      v_plan_credits := public.plan_base_credits(v_active_plan);

      select coalesce(sum(amount), 0)::integer into v_total_transactions
      from public.credit_transactions
      where workspace_id = p_workspace_id;

      v_current_balance := v_plan_credits + v_total_transactions;
      v_balance_after := v_current_balance + p_credit_delta;

      if v_balance_after < 0 then
        raise exception 'credit balance cannot become negative (current: %, delta: %)',
          v_current_balance, p_credit_delta
          using errcode = '22023';
      end if;

      insert into public.credit_transactions (
        workspace_id,
        user_id,
        amount,
        balance_after,
        reason,
        client_operation_id,
        created_at
      ) values (
        p_workspace_id,
        auth.uid(),
        p_credit_delta,
        v_balance_after,
        left(v_reason, 255),
        p_client_operation_id,
        now()
      );
    end if;
  else
    v_active_plan := public.resolve_workspace_active_plan(p_workspace_id);
    v_plan_credits := public.plan_base_credits(v_active_plan);
    select coalesce(sum(amount), 0)::integer into v_total_transactions
    from public.credit_transactions
    where workspace_id = p_workspace_id;
    v_balance_after := greatest(0, v_plan_credits + v_total_transactions);
  end if;

  insert into public.audit_events (
    workspace_id,
    actor_id,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    p_workspace_id,
    auth.uid(),
    'workspace.quota_adjusted',
    'workspace',
    p_workspace_id,
    jsonb_build_object(
      'previous_monthly_tokens', v_ws.ai_quota_monthly_tokens,
      'monthly_tokens', v_new_monthly,
      'credit_delta', coalesce(p_credit_delta, 0),
      'reason', v_reason
    )
  );

  if v_ws.owner_id is not null then
    begin
      insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
      values (
        v_ws.owner_id,
        p_workspace_id,
        'billing_request_decided',
        'Saldo de IA atualizado pela administração',
        format(
          'A equipa ajustou a capacidade do workspace %s (créditos atuais: %s). Motivo: %s',
          coalesce(v_ws.name, 'selecionado'),
          v_balance_after,
          left(v_reason, 180)
        ),
        'billing'
      );
    exception when others then
      null;
    end;
  end if;

  return jsonb_build_object(
    'workspace_id', p_workspace_id,
    'monthly_tokens', v_new_monthly,
    'credit_delta', coalesce(p_credit_delta, 0),
    'credit_balance', v_balance_after
  );
end;
$$;

revoke all on function public.admin_adjust_workspace_quota(uuid, integer, integer, text, uuid) from public, anon;
grant execute on function public.admin_adjust_workspace_quota(uuid, integer, integer, text, uuid) to authenticated;

-- 9) Atualizar formatação e notificações para usar `request_type`/`booster_id` e notificar owner + solicitante
create or replace function public.format_billing_operation_v2(
  p_request_type text,
  p_plan text,
  p_billing_cycle text,
  p_booster_id text,
  p_notes text default null
)
returns text
language plpgsql
immutable
as $$
declare
  v_req_type text := lower(trim(coalesce(p_request_type, 'plan')));
  v_plan_code text := lower(trim(coalesce(p_plan, '')));
  v_plan_label text;
  v_cycle_label text;
  v_booster text := null;
  v_booster_code text := lower(trim(coalesce(p_booster_id, '')));
begin
  v_plan_label := case v_plan_code
    when 'free' then 'Gratuito'
    when 'bronze' then 'Bronze'
    when 'silver' then 'Silver'
    when 'gold' then 'Gold'
    when 'platinum' then 'Platinum'
    else initcap(nullif(v_plan_code, ''))
  end;

  v_cycle_label := case lower(trim(coalesce(p_billing_cycle, 'monthly')))
    when 'annual' then 'Anual'
    else 'Mensal'
  end;

  v_booster := case v_booster_code
    when 'mini' then 'Pack Mini (+25 créditos IA)'
    when 'pro' then 'Pack Pro (+75 créditos IA)'
    when 'master' then 'Pack Master (+200 créditos IA)'
    else null
  end;

  if v_booster is null then
    return public.format_billing_operation(p_plan, p_billing_cycle, p_notes);
  end if;

  if v_req_type = 'booster' then
    return 'Recarga ' || v_booster;
  end if;

  if v_req_type = 'plan_and_booster' then
    return format('Plano %s (%s) + %s', coalesce(v_plan_label, 'Selecionado'), v_cycle_label, v_booster);
  end if;

  return format('Plano %s (%s)', coalesce(v_plan_label, 'Selecionado'), v_cycle_label);
end;
$$;

create or replace function public.notify_billing_request_submitted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_name text;
  v_op text;
  v_amount_fmt text;
  v_method text;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  begin
    select name into v_workspace_name from public.workspaces where id = new.workspace_id;
    v_op := public.format_billing_operation_v2(new.request_type, new.plan, new.billing_cycle, new.booster_id, new.notes);
    v_amount_fmt := public.format_kz_amount(new.amount_kz);
    v_method := public.format_payment_method_pt(new.payment_method);

    insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
    select
      pa.user_id,
      new.workspace_id,
      'billing_request_submitted',
      format('Novo pedido pendente: %s', v_op),
      format('%s submeteu %s (%s via %s · Ref. %s).',
             coalesce(v_workspace_name, 'Um workspace'),
             v_op,
             v_amount_fmt,
             v_method,
             new.payment_ref),
      'admin'
    from public.platform_admins pa;
  exception when others then
    raise warning 'notify_billing_request_submitted falhou: %', sqlerrm;
  end;

  perform public.dispatch_billing_webhook('INSERT', to_jsonb(new), null);
  return new;
end;
$$;

create or replace function public.notify_billing_request_decided()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace_name text;
  v_owner_id uuid;
  v_op text;
  v_amount_fmt text;
  v_reason text;
  v_has_booster boolean;
  v_is_booster_only boolean;
  v_title text;
  v_body text;
  v_recipient uuid;
begin
  if old.status = 'pending'
     and new.status in ('approved', 'rejected') then
    begin
      select name, owner_id into v_workspace_name, v_owner_id
      from public.workspaces
      where id = new.workspace_id;

      v_op := public.format_billing_operation_v2(new.request_type, new.plan, new.billing_cycle, new.booster_id, new.notes);
      v_amount_fmt := public.format_kz_amount(new.amount_kz);
      v_reason := nullif(trim(coalesce(new.rejection_reason, '')), '');
      v_is_booster_only := coalesce(new.request_type, 'plan') = 'booster';
      v_has_booster := coalesce(new.request_type, 'plan') in ('booster', 'plan_and_booster') or new.booster_id is not null;

      if new.status = 'approved' then
        v_title := format('%s aprovado', v_op);
        if v_is_booster_only then
          v_body := format(
            'O teu pedido de %s (%s · Ref. %s) foi aprovado e os créditos de IA já estão disponíveis no workspace %s.',
            v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
          );
        elsif v_has_booster then
          v_body := format(
            'O teu pedido de %s (%s · Ref. %s) foi aprovado. O plano está ativo e os créditos extra já estão disponíveis no workspace %s.',
            v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
          );
        else
          v_body := format(
            'O teu pedido de %s (%s · Ref. %s) foi aprovado e já está ativo no workspace %s.',
            v_op, v_amount_fmt, new.payment_ref, coalesce(v_workspace_name, 'selecionado')
          );
        end if;
      else
        v_title := format('%s rejeitado', v_op);
        v_body := format(
          'O teu pedido de %s (%s · Ref. %s) foi rejeitado. Motivo: %s',
          v_op,
          v_amount_fmt,
          new.payment_ref,
          coalesce(v_reason, 'Não especificado pela equipa de faturação.')
        );
      end if;

      for v_recipient in
        select distinct u_id
        from (values (new.requested_by), (v_owner_id)) as t(u_id)
        where u_id is not null
      loop
        insert into public.user_notifications (user_id, workspace_id, type, title, body, link_page)
        values (
          v_recipient,
          new.workspace_id,
          'billing_request_decided',
          v_title,
          v_body,
          'billing'
        );
      end loop;
    exception when others then
      raise warning 'notify_billing_request_decided falhou: %', sqlerrm;
    end;

    perform public.dispatch_billing_webhook('UPDATE', to_jsonb(new), to_jsonb(old));
  end if;

  return new;
end;
$$;
