-- ============================================================
-- Observação da prova da Fase 1, numa só instrução.
--
-- Porque uma função: o `supabase db query --linked` passa pela Management API,
-- que devolve apenas o resultado da ÚLTIMA instrução do ficheiro. Várias
-- consultas no mesmo ficheiro davam uma tabela e engoliam as outras em silêncio —
-- que é o tipo de resultado parcial que se lê como completo. Uma função que
-- agrega tudo num jsonb só devolve o que existe, e devolve-o todo.
-- ============================================================
create or replace function public.prova_fase1_observar(p_ws uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, vault, pg_temp
as $$
declare
  v_attempts jsonb;
  v_entries jsonb;
  v_sample jsonb;
  v_dups integer;
  v_total integer;
begin
  select count(*) into v_total
    from public.publish_attempts where workspace_id = p_ws;

  -- Número máximo de tentativas para a MESMA chave de idempotência. É este
  -- número que decide o critério de concorrência: 1 = nenhuma duplicação.
  select coalesce(max(n), 0) into v_dups
    from (
      select count(*) as n
        from public.publish_attempts
       where workspace_id = p_ws
       group by idempotency_key
    ) t;

  select jsonb_build_object(
    'total_tentativas', count(*),
    'com_trigger_scheduled', count(*) filter (where triggered_by = 'scheduled'),
    'com_actor_nulo', count(*) filter (where actor_user_id is null),
    'chaves_distintas', count(distinct idempotency_key),
    'entradas_distintas', count(distinct calendar_entry_id),
    'bem_sucedidas', count(*) filter (where status = 'succeeded'),
    'falhadas', count(*) filter (where status = 'failed'),
    'ambiguas', count(*) filter (where status = 'ambiguous'),
    'claimed_por_fechar', count(*) filter (where status = 'claimed')
  ) into v_attempts
  from public.publish_attempts
  where workspace_id = p_ws;

  select jsonb_build_object(
    'entradas', count(*),
    'ainda_scheduled', count(*) filter (where status = 'scheduled'),
    'publicadas', count(*) filter (where status = 'published'),
    'sem_claim', count(*) filter (where publish_claim_id is null),
    'com_erro', count(*) filter (where publish_error is not null),
    'soma_attempt_count', coalesce(sum(publish_attempt_count), 0)
  ) into v_entries
  from public.calendar_entries
  where workspace_id = p_ws;

  select to_jsonb(t) into v_sample
    from (
      select triggered_by,
             actor_user_id,
             status,
             idempotency_key,
             left(coalesce(error, '(sem erro)'), 160) as erro
        from public.publish_attempts
       where workspace_id = p_ws
       order by created_at
       limit 1
    ) t;

  return jsonb_build_object(
    'tentativas', v_attempts,
    'max_tentativas_por_chave', v_dups,
    'total_tentativas', v_total,
    'entradas', v_entries,
    'exemplo', v_sample
  );
end;
$$;

select public.prova_fase1_observar('5f1e0000-0000-4000-8000-0000000000f1'::uuid) as observacao;
