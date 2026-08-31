-- ============================================================
-- 20260831000000_integration_connections_oauth.sql
-- Fix [L1]: a Edge Function linkedin-oauth-callback usa oauth_state
-- e code_verifier, mas a migration 20260107000000 não os criava.
-- Sem estas colunas o fluxo OAuth completo quebra em produção.
-- ============================================================

alter table public.integration_connections
  add column oauth_state text,
  add column code_verifier text;

create index integration_connections_state_idx
  on public.integration_connections (oauth_state)
  where oauth_state is not null;
