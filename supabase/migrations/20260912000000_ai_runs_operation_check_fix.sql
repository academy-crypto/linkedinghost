-- ============================================================
-- 20260912000000_ai_runs_operation_check_fix.sql
-- Fix F1 (P0 / HIGH): sincronizar o CHECK constraint de ai_runs.operation
-- com todas as 14 operações do domínio (AiOperationSchema).
--
-- Inclui: generate_headline, generate_about e generate_hashtags
-- (usadas pelo Architect), que anteriormente falhavam no INSERT
-- levando a queima de tokens no provedor LLM sem gravação em BD nem quota.
-- ============================================================

alter table public.ai_runs drop constraint if exists ai_runs_operation_check;

alter table public.ai_runs add constraint ai_runs_operation_check
  check (operation in (
    'audit_profile',
    'generate_content',
    'suggest_story',
    'generate_calendar',
    'concierge_package',
    'maturity_coaching',
    'generate_cold_connection',
    'generate_follow_up',
    'generate_post_connect_dm',
    'generate_dm_conversion',
    'generate_strategic_comment',
    'generate_headline',
    'generate_about',
    'generate_hashtags'
  ));
