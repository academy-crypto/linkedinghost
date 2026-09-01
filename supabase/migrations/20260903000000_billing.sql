-- ============================================================
-- 20260903000000_billing.sql
-- Billing / upgrade — planos em KZ (FREE→BRONZE→SILVER→GOLD→PLATINUM).
-- O utilizador submete um pedido de upgrade (BillingRequest) com método de
-- pagamento (transferência/Multicaixa Express/UNITEL Money/referência) e uma
-- referência única; o painel admin aprova ou rejeita (status pending→
-- approved/rejected). Adaptado de sindicate_Linkedin (plan-config + Admin).
--
-- RLS igual às restantes tabelas: isolamento por workspace_id via
-- is_workspace_member (security definer).
-- ============================================================

create table public.billing_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  plan text not null
    check (plan in ('free', 'bronze', 'silver', 'gold', 'platinum')),
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'annual')),
  payment_method text not null
    check (payment_method in ('transferencia', 'multicaixa_express', 'unitel_money', 'referencia')),
  payment_ref text not null check (char_length(payment_ref) between 1 and 60),
  amount_kz integer not null check (amount_kz >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  notes text check (notes is null or char_length(notes) <= 2000),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index billing_requests_workspace_idx on public.billing_requests (workspace_id);
create index billing_requests_status_idx on public.billing_requests (status);

alter table public.billing_requests enable row level security;

create policy "billing_requests_select"
  on public.billing_requests for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "billing_requests_insert"
  on public.billing_requests for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "billing_requests_update"
  on public.billing_requests for update to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "billing_requests_delete"
  on public.billing_requests for delete to authenticated
  using (public.is_workspace_member(workspace_id));
