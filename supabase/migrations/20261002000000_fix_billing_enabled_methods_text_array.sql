-- ============================================================
-- 20261002000000_fix_billing_enabled_methods_text_array.sql
-- Corrige `enabled_payment_methods` (`text[]` em `platform_settings`)
-- em `set_billing_request_requested_by`, `get_public_billing_config` e
-- `submit_billing_request`, que assumiam `jsonb` e causavam
-- `invalid input syntax for type json` (HTTP 400).
-- ============================================================

create or replace function public.set_billing_request_requested_by()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(current_setting('request.jwt.claim.role', true), auth.role(), '');
  v_open_pending integer := 0;
  v_enabled_methods text[];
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

    if coalesce(array_length(v_enabled_methods, 1), 0) > 0
       and not (new.payment_method = any(v_enabled_methods)) then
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
    'enabled_payment_methods', to_jsonb(
      coalesce(
        v_row.enabled_payment_methods,
        array['transferencia', 'multicaixa_express', 'unitel_money', 'referencia']::text[]
      )
    ),
    'default_monthly_tokens', coalesce(v_row.default_monthly_tokens, 100000)
  );
end;
$$;

revoke all on function public.get_public_billing_config() from public, anon;
grant execute on function public.get_public_billing_config() to authenticated;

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
  v_enabled_methods text[];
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

  if coalesce(array_length(v_enabled_methods, 1), 0) > 0
     and not (v_method = any(v_enabled_methods)) then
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
