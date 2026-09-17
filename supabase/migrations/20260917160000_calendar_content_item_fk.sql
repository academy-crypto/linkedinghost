-- ============================================================
-- 20260917160000_calendar_content_item_fk.sql
-- Fase 0.4 (plano de correção) — integridade referencial do calendário.
--
-- `calendar_entries.content_item_id` nunca teve foreign key
-- (20260107000000_remaining_entities.sql:20): a associação calendário↔conteúdo
-- era uma promessa do cliente, não uma garantia da base.
--
-- MEDIÇÃO FEITA ANTES DA CONSTRAINT (exigência do adendo §5, passo 5).
-- `select public.publish_health_diagnostics()` devolveu, neste ambiente:
--   calendar_entries_total = 3
--   entries_with_content  = 2
--   orphan_entries        = 2      <- TODAS as que têm conteúdo
--   orphan_workspaces     = 1
--   fk_backfill_required  = true
-- Ou seja: não é um caso residual de 1 em 10 000. Neste ambiente, 100% dos
-- ponteiros existentes são mortos — cada entrada do calendário aponta para um
-- `content_items` que não existe no servidor. Sem backfill, a constraint seria
-- simplesmente recusada pelo Postgres.
--
-- Leitura provável (não provada neste passo): os itens de conteúdo existem no
-- store local mas a linha correspondente nunca chegou ao servidor, porque o
-- trigger `content_gate_guard` (20260106000000_content_and_gate.sql:72-100)
-- rejeitava a transição de estado sem um `content_gate_results` aprovado — e o
-- gate nunca era enviado à cloud (corrigido na Fase 0.2, commit 060e0ad). Os
-- órfãos seriam, portanto, o rasto visível dessa falha silenciosa.
-- Isto é uma HIPÓTESE coerente com a medição; confirmá-la exigiria comparar com
-- o estado local dos utilizadores, que não está acessível deste lado.
--
-- Decisão de backfill: neutralizar o ponteiro morto (SET NULL), preservando a
-- linha do calendário. O adendo rejeita o cascade: apagar um conteúdo não pode
-- apagar o compromisso editorial. E uma entrada `scheduled` com o ponteiro
-- limpo fica automaticamente fora do ciclo de publicação, porque
-- `claim_due_calendar_entry` e `findDueEntries` exigem content_item_id não nulo.
-- O `publish_error` é preenchido para o problema ficar VISÍVEL ao utilizador em
-- vez de desaparecer em silêncio: uma entrada agendada que nunca vai publicar
-- sem ninguém saber é pior do que um erro escrito.
-- ============================================================

-- ------------------------------------------------------------
-- Passo 1: backfill. Tem de correr ANTES da constraint.
-- ------------------------------------------------------------
update public.calendar_entries ce
   set content_item_id = null,
       publish_error = coalesce(
         ce.publish_error,
         'conteúdo associado não existe no servidor — reassocia ou apaga esta entrada'
       ),
       updated_at = now()
 where ce.content_item_id is not null
   and not exists (
     select 1 from public.content_items ci where ci.id = ce.content_item_id
   );

-- ------------------------------------------------------------
-- Passo 2: a constraint.
--
-- `on delete set null` (e não `cascade`): apagar um post não deve apagar o
-- compromisso editorial. A entrada mantém-se, sem conteúdo, e o ciclo de
-- publicação já a ignora por `content_item_id is not null`.
-- ------------------------------------------------------------
alter table public.calendar_entries
  drop constraint if exists calendar_entries_content_item_fk;

alter table public.calendar_entries
  add constraint calendar_entries_content_item_fk
  foreign key (content_item_id) references public.content_items (id) on delete set null;

comment on column public.calendar_entries.content_item_id is
  'Conteúdo a publicar. FK para content_items (on delete set null) desde a Fase 0.4. Uma entrada com este campo nulo nunca é publicada pelo ciclo — é estado de "sem conteúdo", não de "pronto".';
