-- ============================================================
-- 20260906000000_billing_rbac_and_credits_ledger.sql
-- 1. RBAC no Billing: Apenas owner ou approver podem aprovar/rejeitar pedidos.
-- 2. Audit Trail: Trigger em billing_requests que emite audit_events.
-- 3. Comprovativos: receipt_url e receipt_storage_path em billing_requests.
-- 4. Ledger: Tabela credit_transactions para controlo transacional de créditos.
-- 5. IA: ai_runs.operation alinhado com o Zod (14 operações suportadas).
-- ============================================================

-- 1. Helper RLS: utilizador é owner ou approver do workspace?
create or replace function public.is_workspace_approver(ws uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = auth.uid()
      and m.role in ('owner', 'approver')
  );
$$;

-- Atualiza policy de update em billing_requests
drop policy if exists "billing_requests_update" on public.billing_requests;

create policy "billing_requests_update"
  on public.billing_requests for update to authenticated
  using (public.is_workspace_approver(workspace_id))
  with check (public.is_workspace_approver(workspace_id));

-- 2. Colunas de comprovativo em billing_requests
alter table public.billing_requests
  add column if not exists receipt_url text,
  add column if not exists receipt_storage_path text;

-- 3. Trigger de auditoria para decisões de billing
create or replace function public.log_billing_request_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (old.status = 'pending' and new.status in ('approved', 'rejected')) then
    insert into public.audit_events (
      workspace_id,
      actor_id,
      action,
      resource_type,
      resource_id,
      metadata
    ) values (
      new.workspace_id,
      new.decided_by,
      'billing_request_' || new.status,
      'billing_request',
      new.id,
      jsonb_build_object(
        'plan', new.plan,
        'amount_kz', new.amount_kz,
        'payment_method', new.payment_method,
        'payment_ref', new.payment_ref
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_billing_request on public.billing_requests;
create trigger trg_audit_billing_request
  after update of status on public.billing_requests
  for each row
  execute function public.log_billing_request_decision();

-- 4. Ledger de Transações de Crédito
create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  amount integer not null,
  balance_after integer not null check (balance_after >= 0),
  reason text not null check (char_length(reason) between 1 and 255),
  created_at timestamptz not null default now()
);

create index if not exists credit_transactions_workspace_idx on public.credit_transactions (workspace_id);

alter table public.credit_transactions enable row level security;

create policy "credit_transactions_select"
  on public.credit_transactions for select to authenticated
  using (public.is_workspace_member(workspace_id));

-- 5. Atualização da constraint de operações de IA para as 14 operações do domínio
alter table public.ai_runs drop constraint if exists ai_runs_operation_check;
alter table public.ai_runs add constraint ai_runs_operation_check
  check (operation in (
    'audit_profile', 'generate_content', 'suggest_story',
    'generate_calendar', 'concierge_package',
    'maturity_coaching',
    'generate_cold_connection', 'generate_follow_up',
    'generate_post_connect_dm', 'generate_dm_conversion',
    'generate_strategic_comment',
    'generate_headline', 'generate_about', 'generate_hashtags'
  ));
