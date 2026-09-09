-- ============================================================
-- 20260909000000_workspace_select_owner.sql
-- RLS-01: a policy de SELECT de `workspaces` ficava cega à linha nova.
--
-- A policy original (20260101000000_base_workspaces.sql) só deixava ver
-- um workspace via `public.is_workspace_member(id)` — e a linha de
-- `workspace_members` do dono é criada pelo trigger AFTER INSERT
-- (`trg_workspace_add_owner`). Comandos que implicam verificação de
-- visibilidade sobre a própria linha inserida ficavam a ver a policy
-- avaliada ANTES do trigger ter materializado a membership:
--   * `INSERT ... ON CONFLICT DO UPDATE` — é o caminho do
--     `SupabaseGateway.upsert()` (packages/sync/src/gateway.ts), usado
--     pelo outbox (SYNC-01/02) para criar o primeiro workspace → 42501;
--   * `INSERT ... RETURNING` (ex.: `insert(...).select()` do supabase-js)
--     → mesmo 42501.
-- Prova reproduzida em produção (grpxjyubijnueirmoinp): INSERT simples
-- → 201; INSERT com ON CONFLICT ou RETURNING, mesmo owner/claims →
-- 42501; `INSERT ... ON CONFLICT` server-side como `authenticated` com
-- os mesmos claims → 42501.
--
-- Correção: o dono (`owner_id = auth.uid()`) passa a poder ver SEMPRE o
-- próprio workspace, independentemente da membership já existir ou não.
-- É igual ou mais estrito que o estado anterior (todo o dono é membro
-- pelo trigger; a diferença só desbloqueia a janela antes do trigger e
-- cenários de visibilidade na própria inserção). Leitura inalterada para
-- não-membros. `drop policy if exists` + `create policy` = idempotente.
-- ============================================================

drop policy if exists "workspace_members_select" on public.workspaces;

create policy "workspace_members_select"
  on public.workspaces
  for select
  to authenticated
  using (public.is_workspace_member(id) or owner_id = auth.uid());
