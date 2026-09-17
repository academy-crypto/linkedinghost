-- ============================================================
-- 20260917150000_publish_health_diagnostics.sql
-- Fase 0.4 (plano de correção) — pré-requisito de medição.
--
-- O adendo exige que o backfill dos órfãos de
-- `calendar_entries.content_item_id` seja MEDIDO antes de se escrever a FK:
-- sem saber quantas linhas existem a corrigir, não se sabe se a constraint vai
-- ser aceite nem se o backfill é uma operação trivial ou um evento de dados.
--
-- Porque uma função e não uma query corrida à mão: este ambiente não tem psql
-- nem Docker, e `supabase db dump` exige Docker. Uma função de diagnóstico
-- chamável pelo PostgREST é o caminho que resta — e como é só de leitura e não
-- expõe dados de negócio, fica como ferramenta reutilizável de saúde operacional
-- em vez de código descartável.
--
-- Segurança: `security definer` é necessário para agregar contagens SEM
-- devolver linhas (uma contagem sobre a tabela inteira não deve depender da RLS
-- de quem pergunta, senão o número seria diferente por utilizador e deixaria de
-- ser um diagnóstico do sistema). Para isso não se tornar uma fuga de dados:
--   * a função NÃO devolve linhas nem identificadores — só contadores;
--   * a execução é revogada de `anon` e `authenticated` e concedida apenas a
--     `service_role`. A chave anónima não a consegue chamar.
-- ============================================================

create or replace function public.publish_health_diagnostics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_entries integer;
  v_entries_with_content integer;
  v_orphan_entries integer;
  v_orphan_workspaces integer;
  v_scheduled_due integer;
  v_claimed_now integer;
  v_stuck_claims integer;
begin
  select count(*) into v_total_entries from public.calendar_entries;

  select count(*) into v_entries_with_content
    from public.calendar_entries
   where content_item_id is not null;

  -- Órfãos: apontam para um conteúdo que já não existe. É o que impede a FK de
  -- ser criada e o que o backfill tem de neutralizar.
  select count(*) into v_orphan_entries
    from public.calendar_entries ce
   where ce.content_item_id is not null
     and not exists (select 1 from public.content_items ci where ci.id = ce.content_item_id);

  select count(distinct ce.workspace_id) into v_orphan_workspaces
    from public.calendar_entries ce
   where ce.content_item_id is not null
     and not exists (select 1 from public.content_items ci where ci.id = ce.content_item_id);

  -- Saúde do ciclo de publicação (Fase 0.3).
  select count(*) into v_scheduled_due
    from public.calendar_entries
   where status = 'scheduled'
     and content_item_id is not null
     and scheduled_for <= now();

  select count(*) into v_claimed_now
    from public.calendar_entries
   where publish_claim_id is not null;

  -- Claims mortos: um processo morreu depois de reclamar. Expiravam sozinhos pela
  -- janela de 10 minutos, mas se houver muitos é sinal de que algo está a falhar.
  select count(*) into v_stuck_claims
    from public.calendar_entries
   where publish_claim_id is not null
     and publish_claimed_at < now() - interval '10 minutes';

  return jsonb_build_object(
    'calendar_entries_total', v_total_entries,
    'entries_with_content', v_entries_with_content,
    'orphan_entries', v_orphan_entries,
    'orphan_workspaces', v_orphan_workspaces,
    'fk_backfill_required', v_orphan_entries > 0,
    'scheduled_due_now', v_scheduled_due,
    'claims_active', v_claimed_now,
    'claims_stuck', v_stuck_claims
  );
end;
$$;

comment on function public.publish_health_diagnostics() is
  'Fase 0.4: contadores de saúde do ciclo de publicação e do estado do calendário. Não devolve linhas nem identificadores. Execução restrita a service_role.';

-- Só o papel de serviço. Uma contagem global não deve ser exposta à chave anónima.
revoke all on function public.publish_health_diagnostics() from public, anon, authenticated;
grant execute on function public.publish_health_diagnostics() to service_role;
