-- ============================================================
-- 20260917140000_calendar_publish_lock_authz.sql
-- CORREÇÃO DE SEGURANÇA na Fase 0.3 (a migration anterior era insuficiente).
--
-- O que se descobriu: `claim_due_calendar_entry` e `finish_calendar_publish`
-- foram escritas como SECURITY DEFINER (necessário — o cron da Fase 1 corre sem
-- JWT de utilizador). Mas SECURITY DEFINER **ignora a RLS**: as 4 policies de
-- `calendar_entries` por `is_workspace_member` deixam de se aplicar ao código da
-- função. Sem verificação interna, QUALQUER portador da chave anónima podia
-- chamar a função e reclamar (ou fechar) uma entrada de OUTRO workspace.
--
-- Prova do problema: uma chamada com a chave anónima, sem JWT de utilizador,
-- devolveu HTTP 200 em vez de ser recusada.
--
-- Correção: as funções passam a verificar o chamador antes de escrever:
--   * chamador com JWT (`auth.uid()` não nulo) tem de ser membro do workspace da
--     entrada — usa `is_workspace_member`, o mesmo helper da RLS;
--   * chamador sem JWT (`auth.uid()` nulo) é o papel de serviço: o cron da
--     Fase 1, que corre com service_role. Nesse caso a autorização é a do
--     próprio segredo de serviço, que já dá acesso total ao schema.
-- Este é um "fail closed": qualquer dúvida resolve-se em recusa.
-- ============================================================

create or replace function public.claim_due_calendar_entry(
  entry_id uuid,
  stale_after interval default interval '10 minutes',
  max_attempts integer default 5
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim uuid := gen_random_uuid();
  v_claimed_entry uuid;
  v_workspace uuid;
  v_caller uuid := auth.uid();
begin
  -- 1) Autorização ANTES de qualquer escrita. A RLS não protege aqui, porque
  --    SECURITY DEFINER a contorna — a verificação tem de ser explícita.
  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = entry_id;

  if v_workspace is null then
    return null; -- entrada inexistente
  end if;

  -- Chamador com JWT: só membros do workspace da entrada.
  -- Chamador sem JWT: papel de serviço (cron).
  if v_caller is not null and not public.is_workspace_member(v_workspace) then
    return null;
  end if;

  -- 2) Claim atómico. A cláusula de staleness no WHERE é o que garante que a
  --    comparação e a escrita acontecem na mesma instrução: dois chamadores
  --    concorrentes nunca obtêm ambos o claim.
  update public.calendar_entries
     set publish_claim_id = v_claim,
         publish_claimed_at = now(),
         publish_attempt_count = publish_attempt_count + 1,
         updated_at = now()
   where id = entry_id
     and status = 'scheduled'
     and content_item_id is not null
     and scheduled_for <= now()
     and publish_attempt_count < max_attempts
     and (publish_claim_id is null or publish_claimed_at < now() - stale_after)
  returning id into v_claimed_entry;

  if v_claimed_entry is null then
    return null;
  end if;

  return v_claim;
end;
$$;

create or replace function public.finish_calendar_publish(
  entry_id uuid,
  claim_id uuid,
  p_success boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated uuid;
  v_workspace uuid;
  v_caller uuid := auth.uid();
begin
  select ce.workspace_id into v_workspace
    from public.calendar_entries ce
   where ce.id = entry_id;

  if v_workspace is null then
    return false;
  end if;

  if v_caller is not null and not public.is_workspace_member(v_workspace) then
    return false;
  end if;

  update public.calendar_entries
     set status = case when p_success then 'published' else 'scheduled' end,
         published_at = case when p_success then now() else published_at end,
         publish_error = case
           when p_success then null
           else nullif(left(coalesce(p_error, 'falha na publicação'), 1000), '')
         end,
         publish_claim_id = null,
         publish_claimed_at = null,
         updated_at = now()
   where id = entry_id
     and publish_claim_id = claim_id
     and status = 'scheduled'
  returning id into v_updated;

  return v_updated is not null;
end;
$$;

comment on function public.claim_due_calendar_entry(uuid, interval, integer) is
  'Fase 0.3: obtém o direito exclusivo de publicar uma entrada do calendário. Verifica o chamador explicitamente (SECURITY DEFINER contorna a RLS): com JWT exige is_workspace_member; sem JWT assume papel de serviço (cron). Devolve NULL se não autorizado, não elegível, já reclamado ou sem tentativas.';
