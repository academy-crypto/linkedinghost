-- ============================================================
-- 20260920400000_unify_role_vocabulary.sql
-- Unifica o vocabulário de papéis em ('owner','admin','member').
-- 'approver' nunca foi um valor válido desde a CHECK constraint de
-- 20260919120000_fix_workspace_member_rbac.sql — is_workspace_approver()
-- ficou órfã. Esta migração corrige a função para o vocabulário real e
-- documenta a intenção: 'admin' herda a permissão de aprovar billing que
-- antes era exclusiva de 'approver'.
-- ============================================================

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
      and m.role in ('owner', 'admin')
  );
$$;

comment on function public.is_workspace_approver(uuid) is
  'Owner ou admin podem aprovar/rejeitar pedidos de billing. Antes de
   20260919120000 usava role=''approver'', que deixou de ser um valor
   válido; alinhado aqui com a CHECK constraint (owner/admin/member).';
