-- 20260914000000_linkedin_profile_snapshot.sql
-- LINK-01: persistência do snapshot de identidade do LinkedIn (GET
-- https://api.linkedin.com/v2/userinfo), apanhado SERVER-SIDE no
-- linkedin-oauth-callback. Nunca o token, nunca scraping — só os campos que
-- os escopos oficiais `openid profile email` devolvem (sub, name, picture,
-- locale, email). Campos que a API oficial NÃO expõe (headline, experiências,
-- ligações, métricas) continuam indisponíveis por desenho e a UI diz-no.
--
-- Política RLS: nenhuma mudança — SELECT já é restrito a membros do
-- workspace (is_workspace_member); as colunas novas herdam a política da
-- tabela. Escrita: apenas service_role (a Edge Function usa o key de
-- serviço), como já acontece no resto do fluxo OAuth.

alter table public.integration_connections
  add column if not exists profile_snapshot jsonb,
  add column if not exists snapshot_synced_at timestamptz;

comment on column public.integration_connections.profile_snapshot is
  'Instantâneo de identidade do membro (LinkedIn OIDC /v2/userinfo), obtido server-side no callback OAuth. Nunca contém tokens. Fontes/limites: docs/linkedin-matriz-campos-escopos.md';
comment on column public.integration_connections.snapshot_synced_at is
  'Timestamp da última apanha bem-sucedida do snapshot (para a UI distinguir "desconhecido" de "antigo").';
