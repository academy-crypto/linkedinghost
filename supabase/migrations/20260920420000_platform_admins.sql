-- ============================================================
-- 20260920420000_platform_admins.sql
-- Introduz o conceito de Super-Admin de Plataforma.
--
-- Problema: o Ghost Profile e um SaaS multi-tenant. O Luciano e o
-- operador da plataforma e precisa de ver dados de TODOS os workspaces
-- dos seus clientes (billing, subscricoes, audit, membros) -- mas sem
-- que qualquer cliente, mesmo sendo "owner" do seu proprio workspace,
-- possa aceder a consola de Administracao.
--
-- Solucao: tabela platform_admins + helper is_platform_admin()
-- As RLS de cada tabela administrativa passam a ter duas clausulas OR:
--   1. Acesso normal do owner ao seu proprio workspace (como antes).
--   2. Acesso global do platform admin a todos os workspaces.
-- ============================================================

-- 1. Tabela platform_admins
create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.platform_admins is
  'Lista de super-admins da plataforma Ghost Profile. So estes utilizadores
   tem acesso a consola de Administracao cross-workspace.';

alter table public.platform_admins enable row level security;

drop policy if exists "platform_admins_select_self" on public.platform_admins;
create policy "platform_admins_select_self"
  on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

-- 2. Helper is_platform_admin()
create or replace function public.is_platform_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins
    where user_id = auth.uid()
  );
$$;

comment on function public.is_platform_admin() is
  'true apenas para super-admins da plataforma (tabela platform_admins).';

-- 3. Inserir o Luciano como platform admin (apenas se existir em auth.users)
insert into public.platform_admins (user_id)
select '68d45c17-5353-47f8-aed1-1cef02b771a5'::uuid
where exists (
  select 1 from auth.users where id = '68d45c17-5353-47f8-aed1-1cef02b771a5'::uuid
)
on conflict (user_id) do nothing;

-- 4. billing_requests
drop policy if exists "billing_requests_select" on public.billing_requests;
create policy "billing_requests_select"
  on public.billing_requests for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  );

-- 5. audit_events
drop policy if exists "audit_events_select" on public.audit_events;
create policy "audit_events_select"
  on public.audit_events for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  );

-- 6. subscriptions
drop policy if exists "subscriptions_select" on public.subscriptions;
create policy "subscriptions_select"
  on public.subscriptions for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  );

-- 7. credit_transactions
drop policy if exists "credit_transactions_select" on public.credit_transactions;
create policy "credit_transactions_select"
  on public.credit_transactions for select to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  );

-- 8. workspace_members: nova policy para platform admin ver TODOS
drop policy if exists "members_select_platform_admin" on public.workspace_members;
create policy "members_select_platform_admin"
  on public.workspace_members for select to authenticated
  using (public.is_platform_admin());

-- 9. workspaces: platform admin precisa de ler todos os workspaces
drop policy if exists "workspaces_select_platform_admin" on public.workspaces;
create policy "workspaces_select_platform_admin"
  on public.workspaces for select to authenticated
  using (public.is_platform_admin());
