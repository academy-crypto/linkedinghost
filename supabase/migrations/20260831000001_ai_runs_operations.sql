-- ============================================================
-- 20260831000001_ai_runs_operations.sql
-- Fix [A3]: o check de operation em ai_runs só permitia 5 operações
-- (Fase 3). O domínio (packages/domain/src/entities/ai.ts) define 11
-- operações (inclui as 5 da Fase B + maturity_coaching).
-- Sem isto, o sync de AiRuns da Fase B falhava no Supabase.
-- ============================================================

alter table public.ai_runs drop constraint if exists ai_runs_operation_check;

alter table public.ai_runs add constraint ai_runs_operation_check
  check (operation in (
    'audit_profile', 'generate_content', 'suggest_story',
    'generate_calendar', 'concierge_package',
    'generate_cold_connection', 'generate_follow_up',
    'generate_post_connect_dm', 'generate_dm_conversion',
    'generate_strategic_comment', 'maturity_coaching'
  ));
