-- ============================================================
-- 20260917130000_calendar_publish_lock.sql
-- Fase 0.3 (plano de correção) — lock de publicação na base de dados.
--
-- Problema que resolve: a idempotência de agendamento vivia num `Set` em memória
-- do processo (`apps/desktop/src/lib/scheduler.ts:37-40`) mais um `isRunning`
-- global. Isso só protege dentro de UMA instância da aplicação. Duas janelas
-- abertas (ou a Fase 1, com o cron a correr ao mesmo tempo que o utilizador)
-- podiam reivindicar a mesma entrada do calendário e publicar o mesmo post duas
-- vezes — o dano mais visível possível no perfil do utilizador.
--
-- Desenho do protocolo (3 passos, todos com verificação server-side):
--   1. `claim_due_calendar_entry(entry)` — UPDATE condicional atómico. Só
--      devolve claim_id se a entrada estiver `scheduled`, vencida, com conteúdo,
--      e sem claim ativo. A atomicidade garante que dois chamadores concorrentes
--      nunca recebem ambos um claim.
--   2. o trabalho de publicação corre com o claim na mão.
--   3. `finish_calendar_publish(entry, claim, status, ...)` — fecha, exigindo o
--      claim_id correto. Um claim expirado (processo morto) é libertado pela
--      janela de staleness, não pelo passo 3.
--
-- Porque é que isto é separado de `publish_attempts` (Fase 0.2):
--   * `publish_attempts` responde a "já tentei publicar ISTO?" (idempotência por
--     conteúdo/chave) — protege contra retry e contra timeout ambíguo.
--   * o claim responde a "alguém está a publicar ESTA ENTRADA agora?" (exclusão
--     mútua) — protege contra dois workers sobre o mesmo agendamento.
--   São garantias diferentes; uma não substitui a outra.
-- ============================================================

-- ------------------------------------------------------------
-- Colunas de estado do claim.
-- ------------------------------------------------------------
alter table public.calendar_entries
  add column if not exists publish_claim_id uuid,
  add column if not exists publish_claimed_at timestamptz,
  add column if not exists publish_attempt_count integer not null default 0;

-- Guarda de sanidade: o contador de tentativas não pode ser negativo (Postgres
-- não suporta `add constraint if not exists`, daí o drop/if exists antes).
alter table public.calendar_entries drop constraint if exists calendar_entries_attempt_count_check;
alter table public.calendar_entries add constraint calendar_entries_attempt_count_check
  check (publish_attempt_count >= 0);

-- O índice de vencimento (workspace_id, status, scheduled_for) já existe desde
-- 20260904000000_scheduled_publish.sql:18-19 e serve o filtro do claim.

comment on column public.calendar_entries.publish_claim_id is
  'Fase 0.3: token do claim ativo de publicação. Preenchido por claim_due_calendar_entry; libertado por finish_calendar_publish ou pela janela de staleness. Impede que dois workers publiquem a mesma entrada.';
comment on column public.calendar_entries.publish_claimed_at is
  'Fase 0.3: quando o claim ativo foi obtido. Um claim mais antigo que a janela de staleness é considerado morto e pode ser retomado.';
comment on column public.calendar_entries.publish_attempt_count is
  'Fase 0.3: número de tentativas de publicação desta entrada. Serve de travão: sem ele, uma entrada que falhe sempre seria retentada para sempre a cada ciclo.';

-- ------------------------------------------------------------
-- claim_due_calendar_entry — exclusão mútua atómica.
--
-- Devolve o claim_id quando o claim é obtido, NULL quando não o é (por qualquer
-- razão). O chamador não precisa de distinguir os motivos: a resposta é sempre
-- "podes publicar" ou "não podes".
--
-- SECURITY DEFINER: o cron (Fase 1) não tem JWT de utilizador e corre com
-- service_role. A função NÃO pode, por isso, depender de auth.uid() — mas
-- também não pode tornar-se um bypass de isolamento. A garantia de tenant vem
-- de quem chama: no caminho interactivo, a RLS de calendar_entries limita o
-- SELECT às entradas da workspace do utilizador; o cron filtra por workspace e
-- é o próprio sistema. `set search_path = public` é obrigatório num
-- SECURITY DEFINER (padrão já usado em is_workspace_member,
-- 20260101000000_base_workspaces.sql:42-54 e content_gate_guard).
-- ------------------------------------------------------------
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
begin
  -- Guarda contra a única falha que tornaria isto inútil: dois claims vivos
  -- para a mesma entrada. A cláusula de staleness no WHERE é o que garante que
  -- a comparação e a escrita acontecem na mesma instrução atómica.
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

comment on function public.claim_due_calendar_entry(uuid, interval, integer) is
  'Fase 0.3: obtém (ou renova, se o claim anterior estiver morto) o direito exclusivo de publicar uma entrada do calendário. Devolve NULL se a entrada não está vencida, não tem conteúdo, já tem claim vivo, ou esgotou as tentativas.';

-- ------------------------------------------------------------
-- finish_calendar_publish — fecho do claim.
--
-- `p_success` = true  → entrada passa a `published`, limpa o claim.
-- `p_success` = false → entrada volta a `scheduled` (retry permitido), limpa o
--                       claim e regista o erro.
-- Em ambos os casos exige o claim_id correto: um chamador que não tenha o claim
-- (ou cujo claim já expirou) não consegue fechar a entrada.
-- ------------------------------------------------------------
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
begin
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

comment on function public.finish_calendar_publish(uuid, uuid, boolean, text) is
  'Fase 0.3: fecha um claim de publicação. Exige o claim_id correto — um chamador sem o claim não consegue marcar publicado nem libertar a entrada.';

-- ------------------------------------------------------------
-- RLS — nada a alterar. Estas funções são SECURITY DEFINER e escrevem em
-- calendar_entries, que mantém as suas 4 policies por is_workspace_member
-- (20260107000000_remaining_entities.sql:28-44). As colunas novas herdaram-nas.
-- ------------------------------------------------------------
