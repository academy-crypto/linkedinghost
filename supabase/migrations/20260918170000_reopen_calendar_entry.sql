-- ============================================================
-- 20260918170000_reopen_calendar_entry.sql
-- Adiciona a RPC `reopen_calendar_entry` para reabertura atómica e segura de
-- entradas de calendário que falharam ou esgotaram tentativas (publish_attempt_count >= 5).
--
-- O problema:
-- Quando uma publicação falha repetidamente (publish_attempt_count atinge 5) ou
-- entra em estado de erro / ambíguo, a entrada fica presa em `scheduled` com erro.
-- O claim do cron (`claim_due_calendar_entries_cron`) e o claim interativo
-- (`claim_due_calendar_entry`) filtram por `publish_attempt_count < 5`.
-- Sem esta função atómica, a app apenas alterava a memória e o outbox local,
-- sem resetar de forma fiável o contador e os claims na base de dados.
--
-- Garantias:
--   * SECURITY DEFINER com verificação explícita de `is_workspace_member(v_workspace)`
--   * Limpa `publish_error`, `publish_claim_id`, `publish_claimed_at`, `published_at`
--   * Repõe `publish_attempt_count = 0`
--   * Assegura `status = 'scheduled'`
-- ============================================================

create or replace function public.reopen_calendar_entry(p_entry_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace uuid;
  v_caller uuid := auth.uid();
  v_updated uuid;
begin
  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = p_entry_id;

  if v_workspace is null then
    return false;
  end if;

  -- Chamador com JWT tem de ser membro do workspace da entrada
  if v_caller is not null and not public.is_workspace_member(v_workspace) then
    return false;
  end if;

  update public.calendar_entries
     set status = 'scheduled',
         publish_error = null,
         publish_attempt_count = 0,
         publish_claim_id = null,
         publish_claimed_at = null,
         published_at = null,
         updated_at = now()
   where id = p_entry_id
  returning id into v_updated;

  return v_updated is not null;
end;
$$;

comment on function public.reopen_calendar_entry(uuid) is
  'Reabre atomicamente uma entrada de calendário com falha ou tentativas esgotadas, repondo publish_attempt_count a 0 e limpando erros e claims pendentes. Verifica is_workspace_member.';

grant execute on function public.reopen_calendar_entry(uuid) to authenticated, service_role;
