-- ============================================================
-- 20260917120000_publish_attempts.sql
-- Fase 0.2 (plano de correção) — contrato de idempotência de publicação.
--
-- Problema que resolve: `linkedin-publish` aceitava `text` arbitrário do cliente
-- e não tinha chave de idempotência. Um retry depois de um timeout do LinkedIn
-- podia publicar o mesmo post duas vezes no perfil do utilizador — o dano mais
-- visível possível. A idempotência que existia era só do lado do cliente, num
-- Set em memória do processo (`apps/desktop/src/lib/scheduler.ts:37-40`), que
-- não sobrevive a um crash nem cobre duas instâncias.
--
-- Desenho:
--  * UNIQUE (workspace_id, idempotency_key) — é a constraint que torna o
--    "claim" atómico: duas chamadas concorrentes com a mesma chave não podem
--    ambas inserir, logo não podem ambas publicar.
--  * `triggered_by` distingue publicação interactiva de agendada (Fase 1).
--    (Chamava-se `trigger`, que é palavra reservada em Postgres e criaria
--    ambiguidade desnecessária em SQL futuro — ex.: `create trigger`.)
--  * `actor_user_id` fica NULL quando a publicação é agendada, para a pergunta
--    "o que é que o sistema publicou sem eu estar a ver?" ter resposta em BD.
--  * `ambiguous` cobre o caso em que o LinkedIn pode ter recebido o pedido mas
--    não houve resposta. Decisão do plano: avisar e pedir confirmação humana —
--    nunca republicar às cegas.
--
-- Nota deliberada: esta tabela NÃO é o lock do ciclo de agendamento. O lock de
-- reivindicação de entradas do calendário é o passo 4 (Fase 0.3) e vive em
-- `calendar_entries`. Separados para não duplicar responsabilidade.
--
-- `calendar_entry_id` regista apenas a proveniência (que entrada do calendário
-- originou esta tentativa), para auditoria. Fica SEM foreign key de propósito:
-- prender este registo de auditoria ao calendário tornaria o histórico de
-- publicações apagável por uma limpeza de entradas. A integridade que interessa
-- — a ligação ao conteúdo publicado — está no FK para `content_items`.
-- ============================================================

create table if not exists public.publish_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content_item_id uuid not null references public.content_items (id) on delete cascade,
  calendar_entry_id uuid,
  triggered_by text not null check (triggered_by in ('interactive', 'scheduled')),
  actor_user_id uuid references auth.users (id) on delete set null,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 100),
  status text not null check (status in ('claimed', 'succeeded', 'failed', 'ambiguous')),
  restli_id text check (restli_id is null or char_length(restli_id) <= 300),
  error text check (error is null or char_length(error) <= 1000),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  -- O coração do contrato: uma chave de idempotência só pode existir uma vez
  -- por workspace. É isto que impede a publicação duplicada.
  unique (workspace_id, idempotency_key)
);

create index if not exists publish_attempts_workspace_idx
  on public.publish_attempts (workspace_id, created_at desc);

create index if not exists publish_attempts_item_idx
  on public.publish_attempts (content_item_id);

-- ------------------------------------------------------------
-- RLS — mesmo padrão do resto do schema: isolamento por workspace.
-- A Edge Function `linkedin-publish` opera com o JWT do utilizador em todas as
-- operações RLS (nunca com service_role), portanto as policies abaixo são o
-- que efetivamente governa o acesso.
-- ------------------------------------------------------------
alter table public.publish_attempts enable row level security;

create policy "publish_attempts_select"
  on public.publish_attempts for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "publish_attempts_insert"
  on public.publish_attempts for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

create policy "publish_attempts_update"
  on public.publish_attempts for update to authenticated
  using (public.is_workspace_member(workspace_id));

comment on table public.publish_attempts is
  'Fase 0.2: registo de tentativas de publicação no LinkedIn. A UNIQUE (workspace_id, idempotency_key) é o que impede publicação duplicada em retry ou concorrência. `ambiguous` = o LinkedIn pode ter recebido o pedido; exige confirmação humana, nunca republicação automática.';
