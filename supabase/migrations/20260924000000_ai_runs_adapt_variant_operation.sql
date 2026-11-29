-- ============================================================
-- 20260924000000_ai_runs_adapt_variant_operation.sql
-- Adiciona a operação 'adapt_platform_variant' ao CHECK constraint
-- de public.ai_runs.operation, mantendo todas as operações
-- existentes. 100% aditiva e idempotente.
-- ============================================================

do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'ai_runs'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\moperation\M'
  loop
    execute format(
      'alter table public.ai_runs drop constraint if exists %I',
      v_conname
    );
  end loop;
end $$;

alter table public.ai_runs
  drop constraint if exists ai_runs_operation_check;

alter table public.ai_runs
  add constraint ai_runs_operation_check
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
    'generate_hashtags',
    'adapt_platform_variant'
  ));
