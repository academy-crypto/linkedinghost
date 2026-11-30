-- ============================================================
-- 20260925000000_security_rls_rpc_hardening.sql
-- Remediação de segurança P0-1, P0-2, P0-3 e parte RPC de P1-5 (idempotente):
--   - P0-1 & P1-5 (RPC): Remove INSERT/UPDATE direto em credit_transactions
--     para authenticated (escrita apenas via deduct_workspace_credits /
--     service_role); endurece deduct_workspace_credits com filtro
--     workspace_id + client_operation_id, p_user_id forçado a auth.uid() para
--     não-service_role e REVOKE/GRANT explícito.
--   - P0-2: Impõe status = 'pending' e campos de decisão nulos no INSERT de
--     billing_requests; restringe UPDATE de billing_requests exclusivamente a
--     public.is_platform_admin(); adiciona trigger BEFORE UPDATE em
--     public.workspaces protegendo owner_id e colunas ai_quota_*.
--   - P0-3: Aplica guarda fail-closed e REVOKE ALL ... FROM PUBLIC, anon nas
--     RPCs SECURITY DEFINER do calendário (claim_due_calendar_entry,
--     finish_calendar_publish, reopen_calendar_entry).
-- ============================================================

-- ------------------------------------------------------------
-- P0-1 & P1-5 (RPC): credit_transactions & deduct_workspace_credits
-- ------------------------------------------------------------
drop policy if exists "credit_transactions_insert" on public.credit_transactions;
drop policy if exists "credit_transactions_update" on public.credit_transactions;

create or replace function public.deduct_workspace_credits(
  p_workspace_id uuid,
  p_amount integer,
  p_reason text,
  p_client_operation_id uuid default null,
  p_user_id uuid default auth.uid()
)
returns public.credit_transactions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
  );
  v_caller uuid := auth.uid();
  v_effective_user_id uuid;
  v_caller_is_member boolean;
  v_existing public.credit_transactions;
  v_active_plan text := 'free';
  v_plan_credits integer := 10;
  v_total_transactions integer := 0;
  v_current_balance integer := 0;
  v_balance_after integer := 0;
  v_new_tx public.credit_transactions;
begin
  -- 1. Validação de parâmetros
  if p_amount is null or p_amount <= 0 then
    raise exception 'O montante a deduzir deve ser positivo';
  end if;

  if p_reason is null or char_length(p_reason) < 1 or char_length(p_reason) > 255 then
    raise exception 'Motivo da transação inválido (1-255 caracteres)';
  end if;

  -- 2. Verificação de permissões (fail-closed) e autoria do utilizador
  if not v_is_service then
    if v_caller is null then
      raise exception 'Acesso negado: utilizador não autenticado' using errcode = '42501';
    end if;

    select public.is_workspace_member(p_workspace_id) into v_caller_is_member;
    if not coalesce(v_caller_is_member, false) then
      raise exception 'Acesso negado: não és membro deste workspace' using errcode = '42501';
    end if;

    v_effective_user_id := v_caller;
  else
    v_effective_user_id := p_user_id;
  end if;

  -- 3. Lock distribuído/transacional no workspace
  perform pg_advisory_xact_lock(hashtext('credit_balance_' || p_workspace_id::text));

  -- 4. Idempotência isolada por workspace_id + client_operation_id
  if p_client_operation_id is not null then
    select * into v_existing
    from public.credit_transactions
    where workspace_id = p_workspace_id
      and client_operation_id = p_client_operation_id;

    if found then
      return v_existing;
    end if;
  end if;

  -- 5. Derivação do plano ativo e créditos base
  select plan into v_active_plan
  from public.billing_requests
  where workspace_id = p_workspace_id
    and status = 'approved'
  order by coalesce(decided_at, created_at) desc
  limit 1;

  if v_active_plan is null then
    select plan into v_active_plan
    from public.subscriptions
    where workspace_id = p_workspace_id
      and status = 'active'
    order by created_at desc
    limit 1;
  end if;

  if v_active_plan is null then
    v_active_plan := 'free';
  end if;

  case v_active_plan
    when 'bronze' then v_plan_credits := 50;
    when 'silver' then v_plan_credits := 200;
    when 'gold' then v_plan_credits := 500;
    when 'platinum' then v_plan_credits := 999999;
    else v_plan_credits := 10;
  end case;

  -- 6. Soma do histórico de transações existentes no ledger
  select coalesce(sum(amount), 0) into v_total_transactions
  from public.credit_transactions
  where workspace_id = p_workspace_id;

  v_current_balance := v_plan_credits + v_total_transactions;
  v_balance_after := v_current_balance - p_amount;

  -- 7. Validação estrita de saldo suficiente
  if v_balance_after < 0 then
    raise exception 'Créditos insuficientes (saldo atual: %, pedido: %)', v_current_balance, p_amount;
  end if;

  -- 8. Inserção atómica no ledger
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

comment on function public.deduct_workspace_credits(uuid, integer, text, uuid, uuid) is
  'Dedução server-side atómica de créditos com advisory lock por workspace, idempotência por (workspace_id, client_operation_id) e p_user_id forçado a auth.uid() para não-service_role.';

revoke all on function public.deduct_workspace_credits(uuid, integer, text, uuid, uuid) from public, anon;
grant execute on function public.deduct_workspace_credits(uuid, integer, text, uuid, uuid) to authenticated, service_role;

-- ------------------------------------------------------------
-- P0-2: billing_requests & workspaces column protection
-- ------------------------------------------------------------
drop policy if exists "billing_requests_insert" on public.billing_requests;
create policy "billing_requests_insert"
  on public.billing_requests for insert to authenticated
  with check (
    public.is_workspace_member(workspace_id)
    and status = 'pending'
    and decided_by is null
    and decided_at is null
  );

drop policy if exists "billing_requests_update" on public.billing_requests;
create policy "billing_requests_update"
  on public.billing_requests for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create or replace function public.protect_workspace_sensitive_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
    or current_user in ('service_role', 'postgres', 'supabase_admin')
  );
  v_is_platform_admin boolean := coalesce(public.is_platform_admin(), false);
begin
  if new.owner_id is distinct from old.owner_id then
    if not (v_is_service or v_is_platform_admin or old.owner_id = auth.uid()) then
      raise exception 'forbidden: only workspace owner, platform admin, or service_role can change owner_id'
        using errcode = '42501';
    end if;
  end if;

  if new.ai_quota_monthly_tokens is distinct from old.ai_quota_monthly_tokens
     or new.ai_quota_used_tokens is distinct from old.ai_quota_used_tokens then
    if not (v_is_service or v_is_platform_admin) then
      raise exception 'forbidden: only platform admin or service_role can change ai_quota columns'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_workspace_sensitive_columns on public.workspaces;
create trigger trg_protect_workspace_sensitive_columns
  before update on public.workspaces
  for each row
  execute function public.protect_workspace_sensitive_columns();

-- ------------------------------------------------------------
-- P0-3: RPCs SECURITY DEFINER do calendário (fail-closed + REVOKE anon/PUBLIC)
-- ------------------------------------------------------------
create or replace function public.claim_due_calendar_entry(
  entry_id uuid,
  stale_after interval default interval '10 minutes',
  max_attempts integer default 5
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_claim uuid := gen_random_uuid();
  v_claimed_entry uuid;
  v_workspace uuid;
  v_caller uuid := auth.uid();
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
  );
begin
  if not v_is_service and v_caller is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = entry_id;

  if v_workspace is null then
    return null; -- entrada inexistente
  end if;

  if not v_is_service then
    if v_caller is null or not public.is_workspace_member(v_workspace) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  update public.calendar_entries
     set publish_claim_id = v_claim,
         publish_claimed_at = now(),
         publish_attempt_count = publish_attempt_count + 1,
         updated_at = now()
   where id = entry_id
     and status = 'scheduled'
     and content_item_id is not null
     and scheduled_for <= now()
     and publish_attempt_count < max_attempts
     and (publish_claim_id is null or publish_claimed_at < now() - stale_after)
  returning id into v_claimed_entry;

  if v_claimed_entry is null then
    return null;
  end if;

  return v_claim;
end;
$$;

comment on function public.claim_due_calendar_entry(uuid, interval, integer) is
  'Obtém o direito exclusivo de publicar uma entrada do calendário. Fail-closed: exige service_role ou auth.uid() membro do workspace.';

revoke all on function public.claim_due_calendar_entry(uuid, interval, integer) from public, anon;
grant execute on function public.claim_due_calendar_entry(uuid, interval, integer) to authenticated, service_role;

create or replace function public.finish_calendar_publish(
  entry_id uuid,
  claim_id uuid,
  p_success boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated uuid;
  v_workspace uuid;
  v_caller uuid := auth.uid();
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
  );
begin
  if not v_is_service and v_caller is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = entry_id;

  if v_workspace is null then
    return false;
  end if;

  if not v_is_service then
    if v_caller is null or not public.is_workspace_member(v_workspace) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  update public.calendar_entries
     set status = case when p_success then 'published' else 'scheduled' end,
         published_at = case when p_success then now() else published_at end,
         publish_error = case
           when p_success then null
           else nullif(left(coalesce(p_error, 'falha na publicação'), 1000), '')
         end,
         publish_claim_id = null,
         publish_claimed_at = null,
         updated_at = now()
   where id = entry_id
     and publish_claim_id = claim_id
     and status = 'scheduled'
  returning id into v_updated;

  return v_updated is not null;
end;
$$;

comment on function public.finish_calendar_publish(uuid, uuid, boolean, text) is
  'Fecha um claim de publicação. Fail-closed: exige service_role ou auth.uid() membro do workspace.';

revoke all on function public.finish_calendar_publish(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.finish_calendar_publish(uuid, uuid, boolean, text) to authenticated, service_role;

create or replace function public.reopen_calendar_entry(p_entry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace uuid;
  v_caller uuid := auth.uid();
  v_updated uuid;
  v_is_service boolean := (
    coalesce(nullif(auth.role(), ''), current_setting('role', true), '') = 'service_role'
  );
begin
  if not v_is_service and v_caller is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = p_entry_id;

  if v_workspace is null then
    return false;
  end if;

  if not v_is_service then
    if v_caller is null or not public.is_workspace_member(v_workspace) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  update public.calendar_entries
     set status = 'scheduled',
         publish_error = null,
         publish_attempt_count = 0,
         publish_claim_id = null,
         publish_claimed_at = null,
         published_at = null,
         updated_at = now()
   where id = p_entry_id
  returning id into v_updated;

  return v_updated is not null;
end;
$$;

comment on function public.reopen_calendar_entry(uuid) is
  'Reabre atomicamente uma entrada de calendário. Fail-closed: exige service_role ou auth.uid() membro do workspace.';

revoke all on function public.reopen_calendar_entry(uuid) from public, anon;
grant execute on function public.reopen_calendar_entry(uuid) to authenticated, service_role;
