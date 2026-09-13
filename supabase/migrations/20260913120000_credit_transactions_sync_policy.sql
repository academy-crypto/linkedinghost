-- ============================================================
-- 20260913120000_credit_transactions_sync_policy.sql
-- 1. Idempotência por chave no outbox (WP-02): coluna client_operation_id
--    com constraint UNIQUE para prevenir duplicação de transações em retry.
-- 2. Policies de insert e update em credit_transactions para utilizadores
--    autenticados, com isolamento por workspace_id via is_workspace_member.
-- ============================================================

alter table public.credit_transactions
  add column if not exists client_operation_id uuid unique;

create index if not exists credit_transactions_client_op_idx
  on public.credit_transactions (client_operation_id)
  where client_operation_id is not null;

create policy "credit_transactions_insert"
  on public.credit_transactions for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "credit_transactions_update"
  on public.credit_transactions for update to authenticated
  using (public.is_workspace_member(workspace_id));
