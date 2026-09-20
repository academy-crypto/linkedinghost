-- ============================================================
-- 20260920410000_restrict_admin_data_rls.sql
-- Restringe SELECT das tabelas da secção Administração a owner.
-- Antes: qualquer membro do workspace lia billing_requests, audit_events,
-- subscriptions, credit_transactions e a lista de workspace_members.
-- Depois: só owner (ver decisão de design no plano — trocar por
-- is_workspace_owner_or_admin se a decisão for owner+admin).
-- Isolamento ENTRE workspaces não muda (continua garantido por
-- is_workspace_member / is_workspace_owner em todas as policies).
-- ============================================================

-- Helper: só owner (distinto de is_workspace_owner_or_admin, que inclui admin).
create or replace function public.is_workspace_owner(ws uuid)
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
      and m.role = 'owner'
  );
$$;

comment on function public.is_workspace_owner(uuid) is
  'true apenas para o dono do workspace — usada para restringir a secção
   Administração (billing_requests, audit_events, subscriptions,
   credit_transactions, gestão de membros). Distinta de
   is_workspace_owner_or_admin, que também é true para admin e serve para
   permissões de edição de conteúdo partilhado, não para a Administração.';

-- ------------------------------------------------------------
-- billing_requests
-- ------------------------------------------------------------
drop policy if exists "billing_requests_select" on public.billing_requests;
create policy "billing_requests_select"
  on public.billing_requests for select to authenticated
  using (public.is_workspace_owner(workspace_id));

-- ------------------------------------------------------------
-- audit_events
-- ------------------------------------------------------------
drop policy if exists "audit_events_select" on public.audit_events;
create policy "audit_events_select"
  on public.audit_events for select to authenticated
  using (public.is_workspace_owner(workspace_id));

-- ------------------------------------------------------------
-- subscriptions
-- ------------------------------------------------------------
drop policy if exists "subscriptions_select" on public.subscriptions;
create policy "subscriptions_select"
  on public.subscriptions for select to authenticated
  using (public.is_workspace_owner(workspace_id));

-- ------------------------------------------------------------
-- credit_transactions
-- ------------------------------------------------------------
drop policy if exists "credit_transactions_select" on public.credit_transactions;
create policy "credit_transactions_select"
  on public.credit_transactions for select to authenticated
  using (public.is_workspace_owner(workspace_id));

-- ------------------------------------------------------------
-- workspace_members — CUIDADO: esta tabela também é lida pelo fluxo de
-- login normal (fetchWorkspaceFromCloud lê workspace_id da própria linha
-- do utilizador para descobrir o workspace). Por isso NÃO se pode
-- restringir o select genérico a owner, ou todo o login de membros comuns
-- parte. A regra certa aqui é: um membro só pode ver a SUA PRÓPRIA linha;
-- só owner pode ver a lista completa (necessária para a aba "Membros" da
-- Administração).
-- ------------------------------------------------------------
drop policy if exists "members_select" on public.workspace_members;
drop policy if exists "members_select_self" on public.workspace_members;
drop policy if exists "members_select_owner" on public.workspace_members;

create policy "members_select_self"
  on public.workspace_members for select to authenticated
  using (user_id = auth.uid());

create policy "members_select_owner"
  on public.workspace_members for select to authenticated
  using (public.is_workspace_owner(workspace_id));
