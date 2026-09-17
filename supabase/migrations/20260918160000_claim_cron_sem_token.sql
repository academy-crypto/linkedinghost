-- ============================================================
-- 20260918160000_claim_cron_sem_token.sql
-- Remove `access_token` do retorno de `claim_due_calendar_entries_cron`.
--
-- A versão original desta função (20260918120000) devolvia, além dos dados da
-- entrada reclamada, o `access_token` do workspace — uma leitura do Vault por cada
-- linha. Nenhum chamador o usou: a função agendada resolve o token pelo sítio
-- único que o renova (`refresh_linkedin_token`, sob advisory lock), que é
-- exactamente o que a Fase 1 exigia. Ficou portanto uma coluna que:
--
--   * custa uma descriptografia de segredo do Vault por entrada reclamada;
--   * viaja da base de dados para a Edge Function sem necessidade;
--   * e, o que é pior, sugere um contrato que não existe — quem leia a assinatura
--     da função conclui que o token "vem daqui" e que é seguro usá-lo, quando o
--     caminho correcto passa pela função que serializa a renovação.
--
-- Removida em vez de deixada "por precaução": um valor sensível sem consumidor é
-- superfície sem função, e este em particular podia levar alguém a publicar com
-- um token lido fora do lock.
-- ============================================================

-- Nota de execução: `create or replace` NÃO consegue mudar o tipo de retorno de
-- uma função que devolve `table (...)`. O Postgres recusa com 42P13 ("cannot
-- change return type of existing function"), porque a lista de OUT faz parte do
-- contrato. Daí o `drop` explícito antes de recriar. A primeira tentativa desta
-- migration falhou exactamente por isto, e o erro fica registado aqui em vez de
-- virar um detalhe que ninguém volta a encontrar.
-- ============================================================

drop function if exists public.claim_due_calendar_entries_cron(integer);

create function public.claim_due_calendar_entries_cron(p_limit integer default 25)
returns table (
  entry_id uuid,
  workspace_id uuid,
  content_item_id uuid,
  scheduled_for timestamptz,
  claim_id uuid
)
language plpgsql
security definer
set search_path = public, extensions, vault, net, pg_temp
as $$
begin
  -- Fail closed: com JWT de utilizador isto não é o papel de serviço, e um
  -- utilizador não tem nada que varrer o calendário alheio.
  if auth.uid() is not null then
    raise exception 'claim_due_calendar_entries_cron é exclusivo do papel de serviço';
  end if;

  return query
  with candidatos as (
    select ce.id
      from public.calendar_entries ce
      join public.integration_connections ic
        on ic.workspace_id = ce.workspace_id
       and ic.provider = 'linkedin'
       and ic.status = 'connected'
     where ce.status = 'scheduled'
       and ce.content_item_id is not null
       and ce.scheduled_for <= now()
       and ce.publish_attempt_count < 5
       and (ce.publish_claim_id is null or ce.publish_claimed_at < now() - interval '10 minutes')
       and exists (
         select 1 from vault.decrypted_secrets vs
          where vs.name = 'linkedin_token_' || ce.workspace_id::text
       )
       and exists (
         select 1 from vault.decrypted_secrets vs
          where vs.name = 'linkedin_refresh_token_' || ce.workspace_id::text
       )
     order by ce.scheduled_for
     limit greatest(coalesce(p_limit, 25), 0)
       for update of ce skip locked
  ),
  reclamadas as (
    update public.calendar_entries ce
       set publish_claim_id = gen_random_uuid(),
           publish_claimed_at = now(),
           publish_attempt_count = ce.publish_attempt_count + 1,
           updated_at = now()
      from candidatos c
     where ce.id = c.id
    returning ce.id, ce.workspace_id, ce.content_item_id, ce.scheduled_for, ce.publish_claim_id
  )
  select r.id, r.workspace_id, r.content_item_id, r.scheduled_for, r.publish_claim_id
    from reclamadas r;
end;
$$;

comment on function public.claim_due_calendar_entries_cron(integer) is
  'Fase 1: reclama atomicamente um lote de entradas vencidas com token disponível, devolvendo o workspace_id da própria entrada (o tenant vem do dado, nunca do pedido). NÃO devolve o token: quem publica resolve-o por refresh_linkedin_token, o único sítio que o renova sob lock. Exclusivo de service_role; recusa qualquer chamador com JWT.';

revoke all on function public.claim_due_calendar_entries_cron(integer) from public, anon, authenticated;
grant execute on function public.claim_due_calendar_entries_cron(integer) to service_role;
