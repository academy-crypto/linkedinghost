-- ============================================================
-- 20260919110000_workspace_evidence.sql
-- Fase 2 — banco de evidências e métricas próprias.
--
-- Porque é que esta tabela existe (e não é só mais um campo): o
-- `GENERATION_SYSTEM` exige um caso real ou um número no desenvolvimento do
-- post (packages/ai-gateway/src/prompts.ts). Até aqui o modelo era instruído a
-- usar um número real sem que nada no sistema soubesse dizer qual número é
-- real. O resultado previsível é o modelo inventar uma métrica plausível, que
-- o utilizador publica com o nome dele por cima. O roadmap
-- (novas-features.md §1) já pedia "banco de evidências e métricas próprias"
-- exatamente por isto.
--
-- Esta tabela é a FONTE DE VERDADE dessa afirmação:
--   * `ai-gateway` lê as evidências do workspace e injeta-as no prompt, o que
--     dá ao modelo onde se apoiar em vez de o mandar adivinhar;
--   * o gate determinístico (`findUnsupportedNumbers`, no domínio) recusa
--     qualquer número citado que não conste daqui — a única defesa que não
--     depende da boa vontade do modelo.
--
-- Desenho:
--   * `source` é NOT NULL. Uma evidência sem fonte não defende nada, e é
--     precisamente a linha que o gate teria de recusar: deixá-la entrar seria
--     abrir a porta que a tabela existe para fechar.
--   * `number` é NULLABLE. Nem toda a evidência é quantitativa ("liderei a
--     migração para ISO 27001"), e uma linha sem número simplesmente não
--     autoriza nenhum número no gate — comportamento explícito, não ambíguo.
--   * `occurred_on` é `date`, não texto livre: é uma data, e o tipo é o que
--     impede "março" virar uma string que nunca se consegue ordenar.
--   * Não há FK nem coluna para `story_bank_items`. Uma história é matéria
--     narrativa; uma evidência é uma afirmação verificável. O onboarding cria
--     as duas a partir do mesmo input do utilizador (o número que ele escreve
--     na história é também registado como evidência, com fonte "declarado por
--     mim no onboarding"), mas são entidades diferentes por desenho e não se
--     devem fundir: apagar uma história não pode apagar a defesa de um número.
--
-- RLS: mesmo padrão do resto do schema — 4 policies (select/insert/update/
-- delete) por `is_workspace_member(workspace_id)`, com teste positivo e
-- negativo em supabase/tests/database/rls.test.sql (pgTAP).
-- ============================================================

create table if not exists public.workspace_evidence (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  claim text not null check (char_length(claim) between 1 and 500),
  number text check (number is null or char_length(number) between 1 and 120),
  source text not null check (char_length(source) between 1 and 300),
  occurred_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workspace_evidence_workspace_idx
  on public.workspace_evidence (workspace_id, occurred_on desc);

-- ------------------------------------------------------------
-- RLS — isolamento por workspace. As 4 policies são o que efetivamente governa
-- o acesso: o `ai-gateway` lê-as com o JWT do utilizador (nunca com
-- service_role) e a verificação de membership da Edge Function é a segunda
-- linha, não a primeira.
-- ------------------------------------------------------------
alter table public.workspace_evidence enable row level security;

drop policy if exists "workspace_evidence_select" on public.workspace_evidence;
create policy "workspace_evidence_select"
  on public.workspace_evidence for select to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "workspace_evidence_insert" on public.workspace_evidence;
create policy "workspace_evidence_insert"
  on public.workspace_evidence for insert to authenticated
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "workspace_evidence_update" on public.workspace_evidence;
create policy "workspace_evidence_update"
  on public.workspace_evidence for update to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "workspace_evidence_delete" on public.workspace_evidence;
create policy "workspace_evidence_delete"
  on public.workspace_evidence for delete to authenticated
  using (public.is_workspace_member(workspace_id));

comment on table public.workspace_evidence is
  'Fase 2: banco de evidências e métricas próprias do workspace. Fonte de verdade dos números que o conteúdo pode afirmar: o ai-gateway injeta-os no prompt e o gate (findUnsupportedNumbers) recusa qualquer número citado que não conste aqui. `source` obrigatório — sem fonte não é evidência.';
