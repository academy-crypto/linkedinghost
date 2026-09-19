-- ============================================================
-- 20260920100000_reconcile_ambiguous_publish_attempts.sql
--
-- Reconciliação dos `publish_attempts` presos em 'ambiguous'.
--
-- CONTEXTO
--   Até à auditoria de 2026-09-19, `_shared/publish.ts` marcava 'ambiguous'
--   tudo o que não fosse `TokenExpiredError`. 'ambiguous' significa "o LinkedIn
--   pode ter recebido o post, confirma no teu perfil antes de repetir" e, por
--   desenho, NUNCA é republicado automaticamente. Um 429 (limite de taxa) e um
--   400 (payload recusado) são o oposto disso: o LinkedIn respondeu a recusar e
--   não criou nada. Ficaram registos a dizer "talvez tenha saído" sobre posts
--   que com certeza não saíram, com a chave de idempotência bloqueada e uma
--   confirmação humana pendente que ninguém vai dar.
--
-- ESTA MIGRAÇÃO NÃO ESCREVE NADA.
--   Cria duas funções e fica por aí. A escrita exige uma chamada explícita com
--   `p_apply => true`, feita por um humano depois de olhar para a lista. A
--   razão é simples: afirmar retroativamente que um post não saiu é uma
--   afirmação sobre o perfil LinkedIn de alguém, e o custo de errar (o post
--   afinal saiu, o sistema republica, aparece duplicado) é o dano mais visível
--   que este produto pode causar. Uma migração que "arruma" isto sozinha na
--   madrugada do deploy é exactamente a forma errada de o fazer.
--
-- COMO USAR
--   1) Leitura (não escreve):
--        select * from public.list_reconcilable_publish_attempts();
--        select * from public.reconcile_ambiguous_publish_attempts();
--   2) Revisão humana da lista.
--   3) Aplicação, só depois:
--        select * from public.reconcile_ambiguous_publish_attempts(p_apply => true);
--
-- CRITÉRIO DE CLASSIFICAÇÃO
--   A causa é lida do texto guardado em `error`, que o código antigo escrevia
--   como:
--     'resposta do LinkedIn não confirmada: linkedin createPost falhou (429) ...'
--   Só contam como reconciliáveis os códigos 4xx que provam recusa. 401 e 403
--   não aparecem aqui (seguiam por `TokenExpiredError` e fechavam como
--   'failed'), e 5xx, timeouts e falhas de rede ficam como estão — aí a dúvida
--   é real e o 'ambiguous' está correcto.
--
--   Um registo cujo texto não permita determinar a causa com segurança é
--   devolvido como 'not_reconcilable' e NÃO é tocado, nem sequer com
--   `p_apply => true`. Não se adivinha.
-- ============================================================

-- ------------------------------------------------------------
-- Classificador. Isolado de propósito: é a única regra de decisão, e é
-- inspeccionável sem correr nada que escreva.
-- ------------------------------------------------------------
create or replace function public.classify_ambiguous_publish_error(p_error text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    -- Recusa por limite de taxa: o pedido foi rejeitado, nada foi criado.
    when p_error ~ 'falhou \((429)\)' then 'rate_limit'
    -- Recusa determinística por pedido inválido (4xx), excluindo 401/403 que
    -- nunca chegaram a este estado e 429 já tratado acima.
    when p_error ~ 'falhou \((400|404|409|410|422|426)\)' then 'rejected'
    -- Estado genuinamente desconhecido: fica como está.
    when p_error ~ 'falhou \((5\d\d)\)' then 'not_reconcilable'
    else 'not_reconcilable'
  end;
$$;

comment on function public.classify_ambiguous_publish_error(text) is
  'Lê a causa real de um publish_attempt ambíguo a partir do texto do erro guardado.
   Devolve rate_limit | rejected | not_reconcilable. Nunca adivinha: sem prova de recusa, not_reconcilable.';

-- ------------------------------------------------------------
-- Leitura: lista os candidatos, um por linha, sem escrever.
-- ------------------------------------------------------------
create or replace function public.list_reconcilable_publish_attempts()
returns table (
  attempt_id uuid,
  workspace_id uuid,
  content_item_id uuid,
  idempotency_key text,
  triggered_by text,
  created_at timestamptz,
  classification text,
  error_excerpt text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    pa.id,
    pa.workspace_id,
    pa.content_item_id,
    pa.idempotency_key,
    pa.triggered_by,
    pa.created_at,
    public.classify_ambiguous_publish_error(pa.error) as classification,
    left(coalesce(pa.error, ''), 200) as error_excerpt
  from public.publish_attempts pa
  where pa.status = 'ambiguous'
  order by public.classify_ambiguous_publish_error(pa.error), pa.created_at;
$$;

revoke all on function public.list_reconcilable_publish_attempts() from public, anon, authenticated;

comment on function public.list_reconcilable_publish_attempts() is
  'Lista os publish_attempts em ambiguous com a causa inferida. Só leitura. Exclusivo de service_role.';

-- ------------------------------------------------------------
-- Reconciliação. `p_apply` default false = dry run.
-- ------------------------------------------------------------
create or replace function public.reconcile_ambiguous_publish_attempts(
  p_apply boolean default false
)
returns table (
  classification text,
  attempts bigint,
  applied boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated bigint;
begin
  if p_apply then
    -- Só os que a classificação prova serem recusas. `not_reconcilable` nunca
    -- entra neste UPDATE, por mais vezes que a função seja chamada.
    --
    -- O texto do erro é PRESERVADO e prefixado, não substituído: apagar a razão
    -- original para pôr uma etiqueta arrumada destruiria a única evidência de
    -- porque é que a linha mudou de estado.
    update public.publish_attempts pa
       set status = 'failed',
           error = '[reconciliado 2026-09-20: recusa determinística do LinkedIn, o post não foi criado] '
                   || coalesce(pa.error, '')
     where pa.status = 'ambiguous'
       and public.classify_ambiguous_publish_error(pa.error) in ('rate_limit', 'rejected');
    get diagnostics v_updated = row_count;
    raise notice 'reconcile_ambiguous_publish_attempts: % linhas actualizadas', v_updated;
  end if;

  return query
    select
      public.classify_ambiguous_publish_error(pa.error) as classification,
      count(*) as attempts,
      (p_apply and public.classify_ambiguous_publish_error(pa.error) in ('rate_limit', 'rejected')) as applied
    from public.publish_attempts pa
    where pa.status in ('ambiguous', 'failed')
      and (pa.status = 'ambiguous' or pa.error like '[reconciliado 2026-09-20:%')
    group by 1
    order by 1;
end;
$$;

revoke all on function public.reconcile_ambiguous_publish_attempts(boolean) from public, anon, authenticated;

comment on function public.reconcile_ambiguous_publish_attempts(boolean) is
  'Reconcilia publish_attempts presos em ambiguous cuja causa real foi uma recusa 4xx do LinkedIn.
   p_apply default FALSE = dry run (só conta). p_apply TRUE escreve, e só sobre rate_limit/rejected.
   Registos not_reconcilable ficam intactos em qualquer modo. Exclusivo de service_role.';
