-- ============================================================
-- 20260910000000_integration_connections_pending_status.sql
-- Adiciona 'pending' aos valores válidos de status em integration_connections
-- para suportar o estado pré-redirecionamento do fluxo OAuth PKCE (Fase 2.2).
-- ============================================================

alter table public.integration_connections
  drop constraint if exists integration_connections_status_check;

alter table public.integration_connections
  add constraint integration_connections_status_check
  check (status in ('connected', 'revoked', 'expired', 'error', 'pending'));

alter table public.integration_connections
  alter column status set default 'pending';
