-- ============================================================
-- 20260921010000_billing_requests_update_platform_admin.sql
-- PLANO E — Visão cross-tenant do Platform Admin (Fase 1).
--
-- O 20260920420000_platform_admins.sql abriu o SELECT de billing_requests
-- aos super-admins (para a consola de Administracao poder listar pedidos de
-- TODOS os workspaces), mas o UPDATE continuou restrito a
-- is_workspace_approver(workspace_id) — ou seja, a propria equipa do
-- workspace. Um platform admin nao e membro do workspace do cliente, pelo
-- que aprovar/rejeitar um pedido de outro workspace a partir da consola era
-- silenciosamente recusado pela RLS (0 linhas afetadas, sem erro visivel ao
-- utilizador — a UI mostrava "Pedido aprovado com sucesso" e a decisao
-- perdia-se no primeiro F5).
--
-- Sem isto, a Fase 1 ficava a meio: o admin VE o pedido do cliente, mas a
-- decisao nunca chega a base de dados. A clausula `or public.is_platform_admin()`
-- e a contraparte natural da que ja existe no SELECT.
-- ============================================================

drop policy if exists "billing_requests_update" on public.billing_requests;

create policy "billing_requests_update"
  on public.billing_requests for update to authenticated
  using (
    public.is_workspace_approver(workspace_id)
    or public.is_platform_admin()
  )
  with check (
    public.is_workspace_approver(workspace_id)
    or public.is_platform_admin()
  );
