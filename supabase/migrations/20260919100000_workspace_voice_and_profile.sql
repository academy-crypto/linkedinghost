-- ============================================================
-- 20260919100000_workspace_voice_and_profile.sql
-- Fase 2 — a camada de personalização passa a ser dado do workspace.
--
-- O que estava errado antes desta migração, confirmado por código:
--
--  1. `voice` era LOCAL POR DESENHO e não por acidente. `VoiceConfig` existe
--     no domínio desde o início (packages/domain/src/entities/workspace.ts) e
--     é usado na geração determinística, mas nunca teve coluna: o
--     `createWorkspace`/`updateWorkspace` do store declara explicitamente que
--     "voice continua local (sem coluna)" (apps/desktop/src/lib/store.ts) e o
--     payload do outbox omite-o. Consequência real: a voz vivia só no
--     localStorage do browser. Mudar de máquina, limpar o perfil, ou usar
--     outro membro do workspace perdia a configuração — e o `ai-gateway`, que
--     corre no servidor, não tinha de onde a ler.
--  2. Não existia nicho/Topic DNA, frases e enquadramentos banidos, público
--     alvo prioritário nem banco de evidências em lado nenhum do schema. O
--     roadmap (novas-features.md §1) pede os quatro como "camada de dados por
--     utilizador" e o motor universal não os tinha.
--
-- Estas colunas são a camada de dados. O `ai-gateway` lê-as server-side e
-- injeta-as no prompt do motor (Fase 2). A escrita continua pelas vias
-- existentes (outbox do cliente e onboarding), sem alterar a RLS de
-- `workspaces`: as colunas novas herdam as policies da tabela, que já são
-- testadas (positiva e negativa) em supabase/tests/database/rls.test.sql.
--
-- VERIFICAÇÃO DE ÓRFÃOS ANTES DE APLICAR (o plano da Fase 2 exige-o, e a Fase
-- 0.4 já apanhou uma base que não estava limpa). As duas colunas entram com
-- DEFAULT, portanto não há linha que fique com NULL — mas uma linha existente
-- pode ter JSONB com a forma errada, e é isso que se verifica e corrige aqui:
--
--   select count(*) from public.workspaces where voice is not null and jsonb_typeof(voice) <> 'object';
--   select count(*) from public.workspaces where profile is not null and jsonb_typeof(profile) <> 'object';
--
-- (Numa base recém-migrada ambas as colunas são NULL, logo 0. Os UPDATEs
-- abaixo são inofensivos nesse caso e reparadores no outro.)
-- ============================================================

-- ------------------------------------------------------------
-- 1) Colunas. `default` traduz o que o CLIENTE já assumia por omissão, para que
--    uma conta que exista antes desta migração passe a ter exatamente a mesma
--    voz/configuração que tinha em memória — não uma voz nova.
-- ------------------------------------------------------------
alter table public.workspaces
  add column if not exists voice jsonb not null
    default jsonb_build_object(
      'tone', 'neutro',
      'audience', '',
      'language', 'pt-PT',
      'volume', 'medium',
      'preferredHook', null,
      'offLimitsTopics', '[]'::jsonb
    ),
  add column if not exists profile jsonb not null default '{}'::jsonb;

-- ------------------------------------------------------------
-- 2) Reparação de linhas com forma inválida (ver cabeçalho).
--    jsonb_typeof aceita objeto, array, string, número, booleano e null: uma
--    coluna que não seja OBJETO quebraria o leitor (`VoiceConfigSchema`), e o
--    leitor é do lado do servidor — um erro lá é um 500 em geração de conteúdo.
-- ------------------------------------------------------------
update public.workspaces
   set voice = jsonb_build_object(
         'tone', 'neutro',
         'audience', '',
         'language', 'pt-PT',
         'volume', 'medium',
         'preferredHook', null,
         'offLimitsTopics', '[]'::jsonb
       )
 where voice is null or jsonb_typeof(voice) <> 'object';

update public.workspaces
   set profile = '{}'::jsonb
 where profile is null or jsonb_typeof(profile) <> 'object';

-- ------------------------------------------------------------
-- 3) Constraints de conteúdo mínimo. Não reimplementam o Zod (a validação de
--    forma é do `VoiceConfigSchema`); travam apenas a corrupção estrutural que
--    o Zod não consegue apanhar depois de gravada — chave obrigatória ausente
--    ou com o tipo errado, que faria o prompt do ai-gateway ser montado com
--    "tom: undefined".
-- ------------------------------------------------------------
alter table public.workspaces drop constraint if exists workspaces_voice_shape_check;
alter table public.workspaces add constraint workspaces_voice_shape_check check (
  jsonb_typeof(voice -> 'tone') = 'string'
  and jsonb_typeof(voice -> 'language') = 'string'
  and jsonb_typeof(voice -> 'volume') = 'string'
  and jsonb_typeof(voice -> 'offLimitsTopics') = 'array'
);

alter table public.workspaces drop constraint if exists workspaces_profile_shape_check;
alter table public.workspaces add constraint workspaces_profile_shape_check check (
  jsonb_typeof(profile) = 'object'
);

comment on column public.workspaces.voice is
  'Fase 2: VoiceConfig do workspace (tom, público, idioma, volume, hook preferido, tópicos fora de limites). Passa a ser dado do workspace lido SERVER-SIDE pelo ai-gateway — antes vivia só no localStorage do cliente e perdia-se fora desse browser.';
comment on column public.workspaces.profile is
  'Fase 2: perfil editorial do workspace (nicho/Topic DNA, público alvo prioritário, frases e enquadramentos banidos, vocabulário, evidências). Injetado no prompt do motor pelo ai-gateway. O banco de evidências completo vive em public.workspace_evidence (20260919110000).';
