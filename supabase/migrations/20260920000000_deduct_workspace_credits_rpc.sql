-- ============================================================
-- 20260920000000_deduct_workspace_credits_rpc.sql
-- B-001 / B-003: Dedução server-side atómica de créditos com
-- lock distribuído e garantia de idempotência.
-- ============================================================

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
set search_path = public
as $$
declare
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
  if p_amount <= 0 then
    raise exception 'O montante a deduzir deve ser positivo';
  end if;

  if char_length(p_reason) < 1 or char_length(p_reason) > 255 then
    raise exception 'Motivo da transação inválido (1-255 caracteres)';
  end if;

  -- 2. Verificação de permissões (Membro do workspace ou service_role)
  if auth.role() <> 'service_role' then
    select public.is_workspace_member(p_workspace_id) into v_caller_is_member;
    if not coalesce(v_caller_is_member, false) then
      raise exception 'Acesso negado: não és membro deste workspace';
    end if;
  end if;

  -- 3. Lock distribuído/transacional no workspace (evita concorrência e race condition de saldo)
  perform pg_advisory_xact_lock(hashtext('credit_balance_' || p_workspace_id::text));

  -- 4. Idempotência: se client_operation_id foi fornecido e já existe, devolver o registo existente
  if p_client_operation_id is not null then
    select * into v_existing
    from public.credit_transactions
    where client_operation_id = p_client_operation_id;

    if found then
      return v_existing;
    end if;
  end if;

  -- 5. Derivação do plano ativo e créditos base
  -- Prioridade: pedido de faturação aprovado mais recente > subscrição ativa > free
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

  -- Mapeamento dos limites de créditos do domínio
  case v_active_plan
    when 'bronze' then v_plan_credits := 50;
    when 'silver' then v_plan_credits := 200;
    when 'gold' then v_plan_credits := 500;
    when 'platinum' then v_plan_credits := 999999; -- Ilimitado
    else v_plan_credits := 10; -- Free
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
    p_user_id,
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
  'Dedução server-side atómica de créditos com advisory lock por workspace e idempotência por client_operation_id (B-001/B-003).';

revoke all on function public.deduct_workspace_credits(uuid, integer, text, uuid, uuid) from public;
grant execute on function public.deduct_workspace_credits(uuid, integer, text, uuid, uuid) to authenticated, service_role;
