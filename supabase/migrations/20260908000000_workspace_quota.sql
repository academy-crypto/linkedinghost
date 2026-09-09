-- ============================================================
-- 20260908000000_workspace_quota.sql
-- DATA-02: adicionar colunas de quota mensal de IA a `workspaces`.
--
-- A tabela `workspaces` (20260101000000_base_workspaces.sql) só tinha
-- id / name / persona / owner_id / created_at / updated_at. Mas:
--   * o ai-gateway Edge Function (supabase/functions/ai-gateway/index.ts:154-163)
--     faz `.select("ai_quota_monthly_tokens, ai_quota_used_tokens")` e, sem as
--     colunas, lê 0 → devolve 429 "quota esgotada ou não configurada";
--   * fetchWorkspaceFromCloud (apps/desktop/src/lib/authService.ts) não tinha
--     de onde ler a quota real e caía sempre no default.
-- Esta migração cria as colunas. Não reescreve migrações aplicadas (princípio
-- do loop): é aditiva e idempotente (add column if not exists).
--
-- Defaults = 100000 / 0, coerentes com DEFAULT_AI_QUOTA_MONTHLY_TOKENS
-- (packages/domain/src/entities/workspace.ts). Se o default do domínio mudar,
-- rever este valor.
-- ============================================================

alter table public.workspaces
  add column if not exists ai_quota_monthly_tokens integer not null default 100000
    check (ai_quota_monthly_tokens >= 0),
  add column if not exists ai_quota_used_tokens integer not null default 0
    check (ai_quota_used_tokens >= 0);

-- O RLS de `workspaces` (isolamento por owner/membro) mantém-se inalterado;
-- as colunas novas ficam cobertas pelas políticas existentes de select/update.
