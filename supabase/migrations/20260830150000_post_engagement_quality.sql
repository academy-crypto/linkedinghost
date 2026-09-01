-- ============================================================
-- 20260830150000_post_engagement_quality.sql
-- RF-3.1/3.2 — qualidade do engagement: colunas novas para o score
-- ponderado e a matriz de diagnóstico.
--   saves                 (peso 5× no score)
--   long_comments         (comentários com 15+ palavras; peso 15×)
--   replied_within_90min  (resposta a comentário em ≤90min; ×2.3)
-- O RLS existente (is_workspace_member) cobre as novas colunas
-- automaticamente — nada a alterar nas policies.
-- ============================================================

alter table public.post_engagements
  add column saves integer not null default 0 check (saves >= 0),
  add column long_comments integer not null default 0 check (long_comments >= 0),
  add column replied_within_90min boolean not null default false;
