-- ============================================================
-- 20260922010000_workspace_members_update_rls.sql
-- PLANO E (Fase 4 / 4.1) — mudança de papel de membro não persistia.
--
-- `updateWorkspaceMemberRole` (store.ts) só escrevia em memória — a
-- mudança perdia-se no primeiro F5. A causa raiz: NÃO EXISTIA nenhuma
-- policy `for update` em public.workspace_members, pelo que a RLS
-- negava silenciosamente todas as atualizações (0 linhas afetadas,
-- sem erro visível ao utilizador — a UI mostrava "Papel atualizado").
--
-- Esta migration cria a policy em falta, com o MESMO padrão das outras
-- policies administrativas da tabela (20260920410000 /
-- 20260920420000): o owner do workspace decide normalmente; o
-- platform admin pode editar membros de qualquer workspace (Fase 3).
--
-- Nota: a policy só restringe UPDATE. A coluna `role` continua sujeita
-- à CHECK constraint (owner/admin/member, 20260919120000 +
-- 20260920400000), que é a validação de valor; a policy é a
-- validação de permissão.
-- ============================================================

drop policy if exists "workspace_members_update" on public.workspace_members;

create policy "workspace_members_update"
  on public.workspace_members for update to authenticated
  using (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  )
  with check (
    public.is_workspace_owner(workspace_id)
    or public.is_platform_admin()
  );
