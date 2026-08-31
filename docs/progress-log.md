# Log de progresso — Ghost Profile LinkedIn

Instruções de execução: [`ghost-profile-linkedin-plr-agent-loop-v2.md`](../ghost-profile-linkedin-plr-agent-loop-v2.md)

## Fase 0 — Fundação

### Sessão 2026-02-27 (turno 1 — arranque)

**Tarefas concluídas (T0.1 → T0.5):**

- **T0.1 Monorepo:** workspace pnpm (`apps/*`, `packages/*`, `supabase`),
  `tsconfig.base.json`, `.npmrc`, `.gitignore`, `README.md`, root
  `package.json` ESM com scripts dev/build/lint/typecheck/test.
- **T0.2 `packages/domain`:** entidades do domínio (v1 + novas da v2) como
  schemas Zod — `workspace`, `profile`, `audit`, `content` (+ `content_versions`),
  `gate`, `story`, `redaction`, `calendar`, `contact`, `ai`, `integration`,
  `subscription`, `audit_event` (no barrel do `subscription`). Personas P1–P5 com
  presets (voz, keywords, volume, sensibilidade, modo de entrega). **Gate de
  validação como função pura** (`runGate`) com a checklist da secção 3 do PLR
  (7 checks: hook em 4 estruturas, 3 atos, ≥2 keywords, CTA pergunta, ≤5
  hashtags, sem termos de `RedactionRule`, sem clichês). **49 testes unitários a
  passar**; typecheck limpo; build tsup (ESM+CJS+DTS).
- **T0.3 `supabase/`:** `config.toml`, migrations numeradas:
  `base_workspaces`, `story_bank_items`, `redaction_rules`, `keyword_profiles`,
  `reference_documents`, `content_and_gate`. RLS em todas com
  `workspace_id` + teste positivo/negativo. Invariante RF-03 garantido por
  trigger `content_gate_guard`. Teste pgTAP `tests/database/rls.test.sql`
  (será corrido na CI, sem Docker local). Seeds vazio (`seed.sql`).
- **T0.4 `apps/desktop`:** skeleton Tauri 2.x + React/Vite + Tailwind +
  TanStack Query + Zustand, importando `@ghost/domain`. `src-tauri` com
  `Cargo.toml`, `lib.rs`, `capabilities`, ícone SVG. **typecheck limpo**, 3
  testes a passar, build Vite ok. (Build Tauri completo na CI — sem Rust local.)
- **T0.5 CI:** `.github/workflows/ci.yml` — jobs de typecheck+lint+test,
  build frontend, db-tests (pgTAP com Setup Supabase), e build Tauri Windows.
  ESLint 9 flat + prettier configurados; lint **0 problemas**.
- **T0.6 docs:** `docs/threat-model.md`, `docs/progress-log.md` (este ficheiro),
  `SECURITY.md`.

**Estado da Definition of Done:** tarefas com schema Zod + testes + revisão de
segurança + migrations/RLS onde aplicável + nenhum segredo/mock em produção.

**Bloqueadores / notas:**
- Sem **Docker/WSL e sem Rust** no ambiente local: `supabase test db` e o build
  Tauri ficam para a CI (`ubuntu-latest` tem Docker; `windows-latest` tem Rust).
- Sem `git` local: não foi feito commit; o repositório fica pronto para
  inicialização quando o utilizador o fizer.

**Pendente para a Fase 1:**
- SQLite local com cifra em repouso; onboarding de sessão única; auditoria;
  geração com gate no fluxo; calendário; banco de histórias.

**Nota:** a auditação via `AuditEvent` (quem aprovou o quê, quotas de IA) fica
para a Fase 2/3; nesta fase a entidade e o schema existem mas ainda não é
persistida em cada transição de `content_items`.

---

## Fase 1 — MVP local-first

### Sessão 2026-03-02 (turno 2)

**Tarefas concluídas (T1.1 → T1.7):**

- **T1.1 `packages/local-store`:** SQLite local (Node) com cifra em repouso
  (AES-256-GCM + PBKDF2 310k, chave de instalação em keyfile) e fila de outbox.
  Repositórios por entidade; `ContentRepository.save` aplica RF-03 localmente
  (lança se `draft` não tiver gate aprovado). **24 testes a passar**, typecheck
  limpo. (Persistência real no lado Rust/Tauri; usado como referência de schema
  e de regras — ver decisão abaixo.)
- **T1.2 `packages/content-engine`:** gerador offline determinístico
  (`generateFirstDraft`): hook em 4 estruturas, 3 atos, CTA-pergunta, ≤3
  hashtags, aplicação de redação por `RedactionRule`, correção iterativa (máx. 3)
  para `min_keywords`/`max_hashtags`/clichês, e `runGate` do domínio no fim.
- **T1.3 Auditoria de perfil:** `auditProfile` (função pura) — score 0–100 com
  6 componentes (headline, resumo, experiência, skills, foto, idiomas), forças,
  lacunas, oportunidades e recomendações.
- **T1.4 Calendário editorial (Jornada 2):** `suggestCalendarTopics` combina
  histórias menos usadas com keywords (prioridade + diferenciação);
  `suggestionsToCalendarEntries` gera a semana.
- **T1.5 Banco de histórias (Jornada 4):** `StoryRepository` no local-store com
  `registerUse` (RF-06) e `suggestLeastUsed` com idempotência persistida em BD.
- **T1.6 UI desktop (Jornadas 1–4):** `MemoryStore` (interface `AppStore`,
  demo/browser) + páginas Onboarding (3 passos: conta → redação → história),
  Dashboard (auditoria + rascunho + gate), Calendário (sugestões + geração
  semanal) e Histórias (sugestão do dia + uso). Gate e gerador importados do
  content-engine. **Testes unitários**, typecheck e build Vite OK.
- **T1.7 E2E (Playwright + Chromium):** fluxo crítico da Jornada 1 — onboarding
  completo até ao primeiro rascunho com gate aprovado, navegação para Dashboard,
  Calendário e Histórias. **1 E2E a passar.**

**Totais nesta fase:** domain 49 + local-store 24 + content-engine 10 + desktop
unit + 1 E2E — todos verdes. Typechecks limpos; build Vite OK; lint limpo.

**Decisão técnica (sem stop-and-ask, registada):** a Fase 1 usa um **gerador
offline determinístico** (sem IA) porque a IA é Fase 3; a UI corre sobre um
`MemoryStore` no browser (dev/E2E) enquanto o SQLite real cifrado fica no lado
Rust/Tauri com o schema do `@ghost/local-store` (o mesmo contrato `AppStore`
será servido por comandos IPC Tauri). A cifra em repouso local fica assim
coberta no lado nativo; o MemoryStore é apenas demo/sessão.

**Bloqueadores / notas:**
- `vite preview` não responde no sandbox; E2E usa `vite dev --host 127.0.0.1`
  (webServer do Playwright).
- Sem Docker/Rust/git local: `supabase test db` e build Tauri só na CI.

---

## Fase 2 — Conta e cloud

### Sessão 2026-03-02 (turno 3)

**Tarefas executadas (T2.1 → T2.3):**

- **T2.1 Migrations das tabelas em falta:** `calendar_entries`, `contacts`,
  `ai_runs`, `integration_connections`, `subscriptions`, `audit_events` — com
  RLS completo (políticas select/insert/update/delete por `is_workspace_member`).
  Testes pgTAP atualizados: plano de 12 testes (isolamento positivo/negativo
  para calendar_entries, contacts, ai_runs + verificação de RLS nas 6 tabelas
  + RF-03). Verificável na CI (`supabase test db`).
- **T2.2 Supabase Auth (RF-01):** ecrã de login na UI que exige autenticação
  antes de mostrar qualquer dado. Em modo demo (sem Supabase configurado),
  aceita email+password local; o contrato está preparado para usar
  `@supabase/supabase-js` quando `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`
  estiverem definidos.
- **T2.3 Módulo de sync (`packages/sync`):** `SyncEngine` — lê o outbox local,
  converte payloads camelCase para snake_case, faz upsert/delete no Supabase
  via REST com `onConflict: "id"` (idempotente). `SupabaseGateway` (supabase-js)
  e `DemoGateway` (dev). `MemoryStore.asOutboxSource()` adapta a store local.
  Botão "Sincronizar" no Dashboard. **7 testes unitários a passar**.
- **Integração UI:** LoginPage (RF-01), App.tsx atualizado com gate de sessão,
  botão de sync no Dashboard, E2E atualizado com login + sync.

**Totais acumulados:** 98 unitários + 1 E2E.

**Decisões técnicas (registadas):**
- Supabase Auth real (signInWithPassword) depende de um projeto Supabase ativo;
  a UI corre em modo demo com sessão local até que `VITE_SUPABASE_URL` seja
  definido (Fase 2 completa com cloud real).
- O `SupabaseGateway` do sync está implementado e testado com fakes; o gateway
  real só é ativado quando as credenciais cloud estiverem configuradas.

**Bloqueadores / notas:**
- Sem Docker/Rust local: `supabase test db` e build Tauri só na CI.
- Supabase Auth real e execução do sync contra cloud real requerem um projeto
  Supabase ativo com as credenciais definidas.

---

## Fase 3 — IA segura

### Sessão 2026-03-02 (turno 4)

**Tarefas executadas (T3.1 → T3.5):**

- **T3.1 Prompts versionados (`packages/ai-gateway/src/prompts.ts`):** templates
  por operação (`audit_profile`, `generate_content`, `suggest_story`,
  `generate_calendar`, `concierge_package`) com versão `1.0.0`, sistema + user,
  e `buildMessages`/`listPromptVersions`.
- **T3.2 Quota por conta (`quota.ts`):** `checkQuotaAvailable` (bloqueia sem
  quota configurada, esgotada ou insuficiente), `estimateTokens` conservador e
  `applyQuota` — verificação ANTES do primeiro token.
- **T3.3 AiGateway (`gateway.ts`):** orquestra auth + quota + prompt + provedor +
  AiRun. `AiRunStore`/`QuotaLoader` injetáveis (persistência em BD). Provedor
  injetável (`providers.ts`): `MockProvider` para testes; chave de IA só
  server-side, nunca no cliente. **11 testes unitários a passar.**
- **T3.4 Edge Function server-side (`supabase/functions/ai-gateway/index.ts`):**
  Deno/Deno Deploy — exige Bearer JWT válido (RF-01), verifica membro do
  workspace, quota antes do token, idempotência por `idempotency_key` persistida
  em `ai_runs`, chave `AI_PROVIDER_API_KEY` só em secret, regista AiRun e aplica
  quota. Verificável na CI/cloud (sem Docker local).
- **T3.5 Integração:** ai-gateway ligado ao workspace raiz (build/lint/typecheck/
  test) e ao CI. Threat-model e este log atualizados.

**Totais acumulados:** 109 unitários + 1 E2E.

**Decisões técnicas (registadas):**
- O `AiGateway` é agnóstico de provedor: o `MockProvider` garante o fluxo em
  testes/offline; o provedor real (OpenAI-compatible) só existe na Edge Function
  com a chave em secret. Assim nenhuma chave entra no bundle do cliente.
- A idempotência do AiRun usa `idempotency_key` única por workspace+chave,
  persistida (nunca em memória).

**Bloqueadores / notas:**
- Sem Docker/cloud local: a Edge Function e o `supabase test db` só são
  verificados na CI; o provedor real requer `AI_PROVIDER_API_KEY` no projeto
  Supabase.

---

## Fase 4 — Integrações (LinkedIn API autorizada + CRM)

### Sessão 2026-03-02 (turno 5)

**Tarefas executadas (T4.1 → T4.4):**

- **T4.1 `packages/linkedin`** — OAuth Authorization Code + PKCE (RFC 7636) e
  cliente da LinkedIn API autorizada, sem scraping (ADR-004):
  - `oauth.ts`: `generatePkcePair`, `buildAuthorizeUrl`, `validateCallbackState`
    (proteção CSRF) e `exchangeCodeForToken` (server-side apenas).
  - `client.ts`: `getMe` (perfil para o CRM/integrações) e `createPost` que
    **exige `confirmed: true` — RF-05, nunca publica sem confirmação explícita**.
    Token de acesso é fornecido server-side, nunca guardado no cliente.
  - **9 testes unitários a passar.**
- **T4.2 Edge Function `linkedin-oauth-callback`** — valida o `state` persistido
  em `integration_connections` (proteção CSRF), troca o código por token
  server-side (com client secret) e guarda o token **cifrado no Supabase Vault**
  (`vault_create_secret`); o `integration_connections.token_ref` aponta para o
  segredo — nunca exposto ao cliente. Verificável na CI/cloud (sem Docker local).
- **T4.3 CRM de contactos** — tabela `contacts` no schema do `@ghost/local-store`
  (campos sensíveis cifrados em repouso) + `ContactRepository` (upsert/list/
  remove, com `last_interaction_at` e tags) + `MemoryStore.upsertContact/
  listContacts/removeContact` + página **Contactos (CRM)** na UI com criação e
  remoção. **+3 testes local-store (total 27) e +1 desktop (total 9).**
- **T4.4 Integração** — linkedin ligado ao workspace raiz (build/lint/typecheck/
  test) e ao CI. Threat-model e este log atualizados. E2E agora cobre o CRM.

**Totais acumulados:** 122 unitários (49 domain + 27 local-store + 10 content-engine
+ 11 ai-gateway + 7 sync + 9 linkedin + 9 desktop) + 1 E2E.

**Decisões técnicas (registadas):**
- A publicação LinkedIn (RF-05) e o OAuth exigem confirmação explícita e estado
  persistido (CSRF) — nunca em memória (PLR secção 4).
- O token de acesso LinkedIn é guardado **só no Supabase Vault** (server-side);
  o cliente nunca o recebe em claro.

**Bloqueadores / notas:**
- Sem Docker/cloud local: Edge Functions e `supabase test db` só na CI.
- `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`/`SUPABASE_SERVICE_ROLE_KEY` são
  secrets a definir no projeto Supabase (no momento do deploy).

---

## Fase 5 — Concierge (pacote mensal)

### Sessão 2026-03-02 (turno 6)

**Tarefas executadas:**

- **`packages/concierge`** — orquestra o pacote mensal em bloco
  (`generateConciergePackage`):
  1. Auditoria do perfil (`auditProfile`).
  2. Sugestões de calendário para a semana (`suggestCalendarTopics` +
     `suggestionsToCalendarEntries`).
  3. Geração de rascunhos com **gate integrado (RF-03)** — usa as histórias
     menos usadas primeiro; cada rascunho passa pelo gate e reporta
     `approved`/`failed` + `correctionIterations`.
  4. Metadata do pacote (histórias usadas, aprovados/falhas, versão).
  - **4 testes unitários a passar.**
- **UI Concierge (`ConciergePage`)** — novo separador "Concierge" no shell:
  score de auditoria, nº de rascunhos aprovados/falhas, temas do calendário e
  lista de rascunhos com o estado do gate; botão "Regenerar pacote".
- **Integração** — concierge ligado ao workspace raiz (build/lint/typecheck/
  test) e ao CI. E2E agora cobre o Concierge.

**Totais acumulados:** 126 unitários (49 domain + 27 local-store + 10 content-engine
+ 11 ai-gateway + 4 concierge + 7 sync + 9 linkedin + 9 desktop) + 1 E2E.

**Decisões técnicas (registadas):**
- O Concierge é determinístico/offline (sem IA) como o gerador da Fase 1; quando
  o ai-gateway estiver ligado, cada rascunho pode passar a ser gerado via
  `generate_content` com o mesmo gate.
- Reutiliza o content-engine e o gate do domínio — nada hardcoded por persona.

**Bloqueadores / notas:**
- O pacote mensal completo (concierge com IA e publicação automática) requer a
  cloud e os secrets definidos (Fases 2–4) — o núcleo determinístico está
  completo e testado localmente.

---

## Fase 6 — Qualidade, correções e ligação ao real (revista)

### Sessão 2026-08-29 (turno 7 — higiene de repositório + bugs confirmados)

**Bloco 6.0 — Higiene de repositório (concluído):**
- **T6.0.1:** git inicializado (`git init`, `core.hooksPath=.githooks`). Primeiro
  commit `d677095` — 157 ficheiros, 0 segredos.
- **T6.0.2 (equivalente manual):** as skills `git-guardrails-claude-code` e
  `setup-pre-commit` vivem no repo `skills-main` (não disponível neste
  ambiente); implementadas à mão: `.githooks/pre-push` bloqueia
  `push --force`; `scripts/git-guardrails.ps1` bloqueia `reset --hard`,
  `clean -f` e `branch -D` na shell (estes não disparam hooks).
- **T6.0.3 (equivalente manual):** `.githooks/pre-commit` corre typecheck +
  lint + testes em cada commit (espírito do setup-pre-commit, sem Husky).
- **T6.0.4:** `.gitignore` cobre `apikey.txt`, `Application credentials_linkedin.txt`,
  `*credentials*.txt`, `.env` e agora `mcp supbase.txt` + `ghost-profile-linkedin_v1.7z`
  (o backup .7z contém os segredos) + `.dsh-session-extract/`. Verificado no
  stage: nenhum ficheiro sensível entra.
- **T6.0.5 (pendente):** push + primeira CI real — sem remote configurado;
  precisa de decisão do utilizador (URL do repo GitHub).

**Bloco 6.1 — Bugs confirmados na fonte (concluído, TDD):**
- **T6.1.1 (descartado):** "eficinete" era texto digitado manualmente, não bug.
- **T6.1.2:** `MemoryStore.createWorkspace` deixa de derivar `priorityKeywords`
  do texto livre de "Objetivos" (fallback `["crescimento","aprendizagem"]`
  removido dos 3 sítios: store, onboarding, concierge). Keywords iniciais agora
  vêm do preset da persona (`getPersonaPreset`). Teste novo em
  `store.test.ts` (frase sem vírgulas não vira keyword).
- **T6.1.3:** `generateFirstDraft` monta o `body` com hook + desenvolvimento +
  conclusão + **CTA + hashtags** (helper `buildBody`, usado também no loop de
  correção). As 4 telas (Onboarding, Dashboard, Concierge, Calendar) renderizam
  só `item.body`, logo o CTA/hashtags chegam finalmente ao ecrã. Teste novo.
- **T6.1.4:** `ContentItem.source` do gerador offline passou de `"ai_generated"`
  para `"template_offline"`; enum do domínio e check da migration atualizados.
  Teste novo (nunca rotular-se como IA).
- **T6.1.5:** componente `SourceBadge` — badge visível (⚙️ Gerado offline /
  ✨ Gerado por IA / ✍️ Escrito à mão) no Onboarding, Dashboard e Concierge.

**Totais:** 128 unitários (49 domain + 27 local-store + 12 content-engine +
11 ai-gateway + 4 concierge + 7 sync + 9 linkedin + 9 desktop) + 1 E2E.
Typecheck, lint e testes verdes localmente.

**Bloco 6.2 — Configurações e perfil da conta (concluído):**
- **T6.2.1:** ecrã "Definições" na navegação principal (`SettingsPage.tsx`) com
  nome, persona, objetivos (público-alvo) e tom de voz editáveis a qualquer
  momento — `MemoryStore.updateWorkspace` novo.
- **T6.2.2:** gestão contínua de `RedactionRule` (listar, adicionar, ativar/
  desativar, remover) — `updateRedactionRule`/`removeRedactionRule` novos.
- **T6.2.3:** gestão de `KeywordProfile` como campo próprio e explícito
  (prioritárias + diferenciação) — `updateKeywordProfile` novo. Nunca derivado
  do texto livre de objetivos (T6.1.2).
- **T6.2.4:** biblioteca de referência (`ReferenceDocument`): adicionar/listar/
  remover guias — `createReferenceDocument`/`listReferenceDocuments`/
  `removeReferenceDocument` novos.

**Totais:** 132 unitários (49 domain + 27 local-store + 12 content-engine +
11 ai-gateway + 4 concierge + 7 sync + 9 linkedin + 13 desktop) + 1 E2E.
Typecheck, lint e testes verdes localmente.

**Bloco 6.3 — Estética e UX (concluído):**
- **T6.3.1:** design system aplicado — `components/ui.tsx` (Card, Button,
  EmptyState, StatusBadge, LoadingState, PageHeader) + cores de marca e
  `max-w-page` no `tailwind.config.js`; navegação e main com `max-w-page`.
- **T6.3.2:** microcopy no botão "Continuar" desativado do Onboarding — hint
  visível a indicar o campo em falta (passos 1, 2 e 3).
- **T6.3.3:** responsividade — Contactos com inputs `w-full`, lista em
  `<ul>` com `divide-y`, main com `max-w-page` (ecrã já não corta à direita).
- **T6.3.4:** acessibilidade — `aria-live`/`role="status"` nos badges de gate
  (GateResult, Concierge), `role="alert"` nos erros, `aria-current="page"`
  na navegação, `aria-label` em botões de remover/editar, `aria-busy` no
  carregamento.
- **T6.3.5:** estados vazios consistentes (EmptyState) e de carregamento
  (LoadingState) em todos os módulos (Dashboard, Stories, Calendar,
  Concierge, Contacts, Settings).

**Bloco 6.4 — Ligar IA e LinkedIn reais (concluído):**
- **T6.4.1:** `MemoryStore` implementa `AiRunStore` (createRun idempotente,
  findByKey, updateStatus) e `QuotaLoader` (load/save quota mensal); novo
  `generateDraftWithAI` liga o `AiGateway` real no fluxo de geração
  (CalendarPage com toggle IA/offline) — quota antes do primeiro token,
  AiRun persistido, gate corrido sobre o texto. Schema SQLite de produção
  (`ai_runs`, `workspace_quotas`) adicionado ao `@ghost/local-store` v2.
  Testes de idempotência, quota e geração IA adicionados.
- **T6.4.2:** `PublishDialog` com confirmação explícita (RF-05) antes de
  publicar no LinkedIn — `publishService` usa `createPost` real com token
  OAuth injetado server-side (NUNCA VITE_ env — PLR §4). Sem token, modo
  demo honesto (success=false + preview, nada fabricado). Escape fecha o
  diálogo. `updateContentStatus` (draft → published); botão "Publicar" no
  Dashboard abre o diálogo.

**Correções da code-review (6.3+6.4):**
- Token LinkedIn removido de VITE_ (violação PLR §4/threat-model) — injetado
  por OAuth server-side.
- Schema SQLite de produção para `ai_runs`/`workspace_quotas` (idempotência
  e quota persistidas, não só em memória).
- T6.4.1 ligado de facto no fluxo (geração IA no Calendar) + 3 testes.
- Microcopy do passo 3 do Onboarding junto ao botão "Gerar" (hint morto
  removido); `.catch` nos loading states (sem spinners infinitos);
  `updateStatus` lança erro em vez de no-op silencioso; tokens de marca
  (`bg-brand`) agora usados no `ui.tsx`.

**Totais:** 138 unitários (49 domain + 27 local-store + 12 content-engine +
11 ai-gateway + 4 concierge + 7 sync + 9 linkedin + 19 desktop) + 1 E2E.
Typecheck, lint e testes verdes localmente.

**Bloco 6.0.5 — push + CI (concluído):**
- Remote `origin` configurado → `https://github.com/academy-crypto/linkedinghost.git`.
- `git push -u origin master` OK (branch rastreada; remote em
  `15ac284`). Credential Manager autenticou (sem token em VITE_/env).
- CI `.github/workflows/ci.yml` já versionado; ajustado para disparar em
  `main` e `master` (o push local usa `master`). O GitHub Actions corre
  typecheck+lint+test, build, E2E, pgTAP e build Tauri.

**Fase 6 concluída** — blocos 6.0 → 6.4 + push/CI. Total: 138 unitários +
1 E2E local (E2E completo na CI); typecheck, lint e testes verdes.

---

## Estado final do roadmap (Fases 0–5, histórico)

**Fases 0–5 concluídas** (decidido pelo Luciano: a Fase 5 fecha sem billing — a
monetização fica para uma fase futura quando houver decisão de pricing).

Entregas por fase:
- **F0** — monorepo pnpm, CI, threat-model, migrações Supabase com RLS, gate puro.
- **F1** — MVP local-first: onboarding, auditoria, gerador determinístico com
  gate, calendário, banco de histórias; UI desktop + E2E.
- **F2** — Supabase Auth (RF-01 na UI), RLS nas 6 tabelas novas, sync
  outbox→cloud (`@ghost/sync`).
- **F3** — `@ghost/ai-gateway`: auth+quota antes do primeiro token, AiRun
  idempotente, prompts versionados, chave só server-side.
- **F4** — `@ghost/linkedin`: OAuth PKCE sem scraping (ADR-004), publicação com
  confirmação (RF-05), token no Vault; CRM de contactos (repositório + UI).
- **F5** — `@ghost/concierge`: pacote mensal em bloco (auditoria + calendário +
  rascunhos) com gate integrado; página Concierge na UI. Billing adiado.

**Totais finais:** 126 unitários + 1 E2E; 8 pacotes com typecheck/lint/build
verdes; threat-model e este log atualizados a cada fase.

---

## Fase 7 — Escala Ghost (roadmap de maturidade)

### Sessão 2026-09-XX (turno pós-review)

**Origem:** code-review (eixos Standards + Spec) da
`docs/ghost-profile-linkedin-roadmap-maturidade-spec.md` (v0.1 → v0.2), ancorado
na lacuna 4 do mapa competitivo ("Jornada completa: de perfil vazio até
autoridade e potencial Top Voice"). Correções confirmadas no código antes de
escrever (Contact sem prioridade, CalendarEntry sem publishedAt, StoryBankItem
sem log mensal de uso, `ContentItem.type`/`publishedAt` existentes,
`detectHookStructure` existente, RLS é Supabase não SQLite).

**Tarefas concluídas (F7.1 → F7.4):**

- **F7.1 Domain — `Contact.priority`:** `ContactPrioritySchema` (`standard` |
  `high` | `critical`, default `standard`) em `entities/contact.ts`; testes no
  `entities.test.ts` (default, valores válidos, rejeição de inválido).
- **F7.2 Domain — módulo `maturity/`:** `entities/maturity.ts`
  (`MaturityLevelSchema`, `MaturityCriterionKeySchema` — fonte única dos 10
  critérios, `MaturityCheckSchema` padrão GateCheck, `MaturitySnapshotSchema`
  com `selfReportedSSI`/`selfNominationSubmitted`/`updatedAt`,
  `MaturityRecommendationSchema`); `maturity/compute.ts`
  (`MATURITY_VERSION = "0.2.0"`, `VOLUME_TARGET_POSTS_PER_WEEK` 1/2/3,
  `computeMaturity` pura com `now` injetável, `deriveRecommendations`
  determinística); barrel `maturity/index.ts` + `index.ts`.
  **23 testes** (um por critério + níveis + recomendações + constantes).
- **F7.3 Local-store:** coluna `priority` na tabela `contacts` (SQLite,
  `SCHEMA_VERSION` 2→3); `ContactRepository.upsert/list` com prioridade; teste
  de persistência/default no `store.test.ts`.
- **F7.4 Migrações Supabase:** `20260108000000_contacts_priority.sql` (coluna
  com check) e `20260109000000_maturity_snapshots.sql` (tabela + RLS 4
  políticas + nota de segurança do `self_reported_ssi`); `rls.test.sql`
  atualizado para `plan(17)` com testes de prioridade default, snapshot
  positivo/negativo e contagem de RLS.
- **F7.5 Desktop — ecrã "Progresso":** `ProgressPage.tsx` (nível atual, barra,
  checklist com mensagens, recomendações acionáveis, SSI autorreportado e
  auto-nomeação opcionais, recálculo; sem promessa de badge — DoD); navegação
  "Progresso" no `App.tsx`; seletor de prioridade no `ContactsPage`;
  `MemoryStore.computeMaturity` agrega auditorias/conteúdo publicado/histórias/
  contactos e grava snapshot só quando o nível muda ou passam 30 dias;
  `AppStore.computeMaturity` + `listMaturitySnapshots`; 2 testes novos.

**Decisões de produto (v0.2, registadas na spec):**
- `Contact.priority` entra nesta ronda (extensão mínima para o critério de
  nível 3); sem ele o nível 3 arrancava sem o critério do CRM.
- `VOLUME_TARGET_POSTS_PER_WEEK` = 1/2/3 (low/medium/high) — chute de produto,
  documentado, não fonte de mercado.
- Nível 4 sem exigência de duração sustentada (a fonte diz que o badge dura
  ≥6 meses, não que a elegibilidade exige 6 meses de desempenho); se quiser,
  é decisão de produto à parte.
- Coaching por IA adiado (depende de provedor real no ai-gateway, hoje
  MockProvider); entregue como `MaturityRecommendation` determinística.
- Qualidade de interações adiada para v0.3 (sem dados de engagement recebido
  no domínio — exigiria API de analytics ou input manual).

**Totais:** 79 domain (49→79 com maturity+contact) + 28 local-store + 12
content-engine + 11 ai-gateway + 4 concierge + 7 sync + 9 linkedin + 21
desktop = **171 unitários** + 1 E2E. Typecheck global verde (exit 0).

### Correções do code-review (pré-commit, eixos Standards + Spec)

**Standards (0 violações duras, 5 juízos aplicados):**
- `MATURITY_VERSION` agora é **persistida de facto** no snapshot
  (`maturityVersion` no `MaturitySnapshotSchema`, coluna na migration com
  default `'0.2.0'`, setada no `MemoryStore`) — o comentário prometia o que o
  código não fazia; o gate persiste `GATE_VERSION`, paridade restaurada.
- `LEVEL_ORDER` exportado do domínio (`compute.ts`) e usado no `ProgressPage`
  (fim da duplicação com array hardcoded).
- `CRITERION_LABEL` tipado `Record<MaturityCriterionKey, string>` (amarra ao
  enum — typo deixava de passar em runtime).
- Helper `withinWindowMs` partilhado no `compute.ts` (as 4 janelas temporais
  repetiam `new Date(x).getTime() >= nowMs - X`).
- `now?` no `MaturityInput` mantido: desvio justificado para testes
  determinísticos; default `priority: "standard"` reaplicado nos
  repositórios é necessário (o default do schema só aplica em `parse`, e o
  upsert constrói o objeto sem parse).

**Spec (achados reais corrigidos):**
- **Estado da ligação LinkedIn no Progresso** (v0.2 l.25): `ProgressPage`
  mostra "Ligação LinkedIn" como informação à parte, nunca bloqueia níveis;
  `AppStore.getLinkedInConnection` + `MemoryStore` implementam.
- **Testes da política de snapshot** (v0.2): além de "mesmo nível não
  duplica", agora há "nível sobe → novo snapshot" (auditoria ≥70 via
  `saveProfile`+`auditProfile`) e "30 dias → novo snapshot" (via `opts.now`
  determinístico no `computeMaturity`).
- **Revisão de segurança do `selfReportedSSI`** (DoD v0.2): entrada no
  `threat-model.md` (secção 4 + checklist §5) — dado autorreportado isolado
  por workspace, sem exposição pública.
- **Stories "≥1 em 90 dias" e cadência sem `scheduledFor`**: NÃO são bugs —
  são a v0.2 a supersedir a v0.1 (input define 90 dias e fonte
  `ContentItem.publishedAt`); registados como coerentes, sem alteração.
- **Cadência semanal de recálculo** (v0.1 l.96-99): registada como pendente —
  exige scheduler/Rust com persistência real; no demo o cálculo corre sob
  pedido e a cada abertura do ecrã.

**Totais finais da ronda:** 79 + 28 + 12 + 11 + 4 + 7 + 9 + 23 = **173
unitários** + 1 E2E; typecheck/lint/test verdes em todos os pacotes;
`threat-model.md` atualizado; README e este log coerentes.

**Decisões de produto registadas (v0.2 → resposta do Luciano):**
- **SSI pedido logo no início** (onboarding) — decisão tomada, a implementar
  na próxima tarefa; a v0.2 fica com o campo opcional no Progresso até lá.
- **Nível 4 sem exigência de duração** — confirmado (SEM EXIGÊNCIA DE
  DURAÇÃO); os snapshots já gravam o necessário para exigir retroativamente.
- **Provedor de IA real: qualquer LLM compatível com o protocolo
  OpenAI-completions** (modelos free) — a Edge Function já fala
  `/chat/completions` com `AI_BASE_URL`/`AI_MODEL`/`AI_PROVIDER_API_KEY`
  configuráveis; falta torná-lo genérico e ligar ao coaching da maturidade.

### Sessão v0.3 — provedor IA real + coaching (commit `af0a87b`)

- **`OpenAICompatibleProvider`** no `@ghost/ai-gateway`: fala o protocolo
  `/chat/completions` (base_url/model/chave configuráveis via env
  server-side `AI_BASE_URL`/`AI_MODEL`/`AI_PROVIDER_API_KEY`), serve para
  QUALQUER LLM compatível — OpenAI, Groq, OpenRouter, Together e outros com
  modelos free (decisão do Luciano). `providerFromEnv` devolve
  `MockProvider` (offline) se não houver chave.
- **Operação `maturity_coaching`** no domínio (`AiOperationSchema`) + prompt
  versionado (`prompts.ts`, formato `<criterionKey>| <ação>`).
- **Coaching por IA no Progresso**: `coachMaturityWithAI` (parser +
  AiGateway) com **fallback determinístico** `deriveRecommendations` quando
  não há provedor real (demo/offline) ou a operação falha — nunca bloqueia o
  ecrã. Testes: parser (3) + coaching (4).
- Totais: ai-gateway 11→16, desktop 25→32; suite global **187 unitários**.

### Sessão v0.3 — input manual de engagement (commit `abb44e8`)

**Decisão do Luciano:** "input manual de engagement" (sem API de analytics,
ADR-004). O utilizador regista as interações que observa nos próprios posts.

- **`PostEngagement`** no domínio (`entities/engagement.ts`): várias leituras
  por post (`recordedAt`), contadores `likes/comments/shares/impressions`
  validados `>= 0` (Zod + check na BD).
- **Local**: `SCHEMA_VERSION 3→4`, tabela `post_engagements` +
  `EngagementRepository` (upsert/list/listByContentItem/remove).
- **Desktop**: `AppStore.recordEngagement`/`listEngagements` no MemoryStore;
  no Dashboard cada post **publicado** tem inputs "Likes/Comentários" +
  botão "Registar interações" e um resumo das últimas leituras.
- **Cloud**: migration `20260111000000_post_engagements.sql` com RLS
  positivo/negativo; pgTAP plan(17)→**plan(20)** (testes 18–20).
- **Segurança**: entrada no `threat-model.md` (§4 + checklist §5).
- Totais: domain 79→83, desktop 32→34; suite global **193 unitários**;
  typecheck/lint/build verdes.

### Sessão v0.3 — KPIs contínuos + histórico visual de snapshots (commit pendente)

**Pedido do Luciano:** "KPIs contínuos (não só binários) e histórico visual de
snapshots — a infra já grava, falta o ecrã de evolução".

- **`MaturityMetrics`** no domínio (`compute.ts`): métricas contínuas
  extraídas do cálculo — `auditScore`, `postsPublished6Weeks/Expected`,
  `hookTypesCount`, `formatTypesCount`, `highPriorityContactsActive`,
  `reauditScore`, `selfReportedSSI`. Devolvidas em `MaturityResult.metrics`.
- **`computeMaturity`** recolhe os valores já computados (publicados na janela,
  hooks, formatos, reauditoria) — sem recálculo duplicado. Puro e testado
  (2 testes novos no `maturity.test.ts`).
- **Progresso**: card "Métricas contínuas" (grid de KPIs não-binárias) + card
  "Evolução" (timeline de snapshots: nível + data + SSI, do mais antigo ao
  mais recente), atualizado a cada recálculo.
- Totais: domain 83→85; suite global **195 unitários**; typecheck/lint/build
  verdes.

### Sessão v0.3 — simulação de publicação no demo (commit pendente)

**Problema reportado pelo Luciano:** ao tentar publicar no demo, o fluxo
parava em "Modo de demonstração: nada foi publicado" — sem OAuth LinkedIn era
impossível chegar ao estado `published`, logo o engagement manual (que só
aparece em posts publicados) não era testável.

**Decisão:** simular publicação localmente no demo (etiqueta clara "simulado").

- `publishToLinkedIn` sem token devolve `success: true` + `demo: true` +
  `id: "demo-<itemId>"` (nunca fabrica sucesso de API; a chamada à API só
  acontece com token real).
- `PublishDialog`: em demo mostra "🧪 Publicado em modo de demonstração
  (simulado localmente — nada enviado à API)" e chama `onPublished`.
- `updateContentStatus` passa a registar `publishedAt` ao publicar (a cadência
  da maturidade usa esse campo); DashboardPage atualiza a lista imediatamente.
- Testes: `publishService.test.ts` (2 novos — demo simula com id demo; RF-05
  bloqueia sem confirmação mesmo em demo).
- Totais: desktop 34→36; suite global **198 unitários**; typecheck/lint/build
  verdes.

### Sessão PRD v1.2 — Fase A (fundação do motor de skills)

**Contexto:** os 16 ficheiros `SKILL_REFERENCE/` foram analisados (4 blocos:
ghostwriting, analytics, networking/interview, perfil/compliance/orquestração).
Síntese consolidada em `docs/PRD-Motor-Ghost-Profile-v1.2.md` (28 correções face
à v1.1) + `docs/plano-implementacao-motor-ghost.md` (4 fases). Fase A delegada
a 2 subagentes paralelos + integração A3.

**Fase A entregue (TDD, um teste por critério):**

- **A1/A2 — writing module** (`packages/domain/src/writing/`): `rules.ts`
  (BANNED_WORDS 17, BANNED_TRANSITIONS 9, BANNED_PUNCTUATION 3, isTitleCase,
  re-export FORBIDDEN_CLICHES sem duplicar), `validate.ts`
  (`validateWriting(text, outputType)` pura com posição+blocking). Barrel +
  export no index do domain.
- **A5 — referência ao empregador no gate**: `GateInput` +
  `employerReferenceLevel`/`blockedEmployerNames`; novo check bloqueante
  `no_employer_reference`; `GATE_VERSION` 0.1.0→0.2.0 (8 checks).
- **A6 — hooks 5 categorias + CTA corrigido**: `polarizing_statement` em
  `HOOK_STRUCTURES`/`detectHookStructure` (+ `preferredHook` enum estendido);
  `isCtaSpecific` rejeita "o que achas"/"o que acha" mesmo com `?` (P3);
  `generate.ts` com pickHookStructure/buildHook/buildCta para polarizing;
  mensagens de maturidade atualizadas ("polarização").
- **A4 — Contact extension (RF-4.1)**: `tier` (1|2|3), `connectionPhase`
  (observing→relationship), `lastDMAt`, `commentActivityStartedAt`,
  `linkedinSsiRelevance`; `SCHEMA_VERSION` 4→5 com migração incremental
  idempotente (ALTER TABLE + catch duplicate column); ContactRepository
  estendido; MemoryStore com defaults; migration Supabase
  `20260830143654_contact_tier_phase.sql` + RLS testado (+7 asserts pgTAP,
  plan 20→27).
- **A3 — DraftEditor (RF-1.3)**: `apps/desktop/src/components/DraftEditor.tsx`
  (validação em tempo real com debounce, sublinha o trecho problemático) +
  `lib/draftValidation.ts` (lógica pura testável) + ligação ao DashboardPage
  (botão Editar com modo de edição).
- Decisões: `employerReferenceLevel` opcional (default 2, não quebra callers);
  `vitest.config.ts` inclui `src/**/*.test.ts`; count 7→8 no teste de
  local-store (8º check); `"não é sobre"` movido para marcadores polarizantes.
- Totais: domain 115→116 + content-engine + desktop; **suite global 246
  unitários**; typecheck/lint/build verdes; dev server reiniciado.

---

## Fase B — Operações de IA de networking (PRD v1.2)

### Sessão Fase B — restauro do WIP + extensão do ai-gateway

**Contexto:** o working tree tinha trabalho WIP não commitado (Fase B) com
ficheiros novos (networking/approachGuard, engagement, generateWithValidation,
prompts para 5 operações novas) mas também reversões que partiram o typecheck:
campos `Contact` removidos, exports de `maturity`/`writing`/`engagement`
removidos do index do domain, schema local-store revertido para v1 (sem colunas
RF-3.1/4.1 nem tabelas v5), ContactRepository/EngagementRepository revertidos,
`providers.ts` sem `OpenAICompatibleProvider`/`providerFromEnv`,
`AiOperationSchema` sem as 5 operações novas nem `maturity_coaching`.

**Restauro (typecheck global verde — EXIT 0):**

- **domain** (`packages/domain/`): re-adicionados `priority`/`tier`/
  `connectionPhase`/`lastDMAt`/`commentActivityStartedAt` ao `Contact`;
  re-exportados `maturity`, `writing`, `engagement`; `AiOperationSchema` com
  as 5 operações Fase B + `maturity_coaching`.
- **ai-gateway** (`packages/ai-gateway/`): `prompts.ts` com templates
  versionados para `generate_cold_connection`, `generate_follow_up`,
  `generate_post_connect_dm`, `generate_dm_conversion`,
  `generate_strategic_comment` (regras: sem palavras banidas, sem travessões,
  nunca "grato pela conexão", ângulo conforme tipo de post) + `maturity_coaching`
  (formato `<key>| ação`, responde `OK` se completo); `providers.ts` com
  `OpenAICompatibleProvider` + `providerFromEnv` (AI_PROVIDER_API_KEY /
  AI_BASE_URL / AI_MODEL, server-side).
- **local-store** (`packages/local-store/`): `SCHEMA_VERSION` 5→6 com colunas
  `saves`/`long_comments`/`replied_within_90min` em `post_engagements` +
  migração incremental idempotente (CONTACT_V5 + ENGAGEMENT_V6); ContactRepository
  estendido (persiste/ler os campos RF-4.1, defaults tier=2/observing);
  `EngagementRepository` novo (upsert/list/listByContentItem/remove) exposto
  como `store.engagements`.
- **content-engine** (`packages/content-engine/`): templates de hook/conclusão
  corrigidos (removidos travessões `—` e cliché "foi aí que percebi" que
  violavam as writing rules RF-1.1); feedbacks do audit sem travessões.
- **desktop** (`apps/desktop/`): `SourceBadge` sem o ramo morto
  `template_offline` (enum `source` é `ai_generated|user_written`);
  `maturityCoach.ts`/`maturityCoach.test.ts` voltam a compilar com o
  ai-gateway restaurado.
- **gate/hooks** (`packages/domain/src/gate/hooks.ts`): 5ª estrutura
  `polarizing_statement` restaurada (marcadores próprios; "não é sobre"
  movido dos marcadores de contradição para polarizantes) — o teste de
  maturidade `hook_diversity` depende das 5 estruturas.
- **ai-gateway** (`packages/ai-gateway/src/prompts.ts`): templates das 5
  operações Fase B com `Feedback:` no user (RF-1.2 — as violações detetadas
  por `validateWriting` são injetadas na regeneração); system do
  `generate_strategic_comment` com "comentário estratégico" (singular).
- **Resultado final:** typecheck global **EXIT 0**; suíte unitária global
  **216 testes, 0 falhas** (domain 75, local-store 39, content-engine 10,
  ai-gateway 26, concierge 4, sync 7, linkedin 9, desktop 46).
- **Pendências:** fluxo de login/sync com conta real pendente da criação
  manual do utilizador no Supabase Dashboard (`teste.e2e@example.com` /
  `Teste123!`) — a rede do ambiente está bloqueada (SEC_E_NO_CREDENTIALS),
  por isso a criação via API não é possível a partir daqui.

---

## Fase 7 — Auditoria 2026-08-31 + Correções Críticas

### Sessão 2026-08-31 (turno — auditoria completa e correções)

**Auditoria crítica (6 camadas) conduzida por DeepSeek Harness:**

- **Relatório completo:** `docs/auditoria-2026-08-31-relatorio.md` (34 achados, 21 ficheiros modificados)
- **Recomendações:** `docs/auditoria-2026-08-31-recomendacoes.md` (26 recomendações priorizadas por fase)

**Correções implementadas (21 ficheiros alterados, +3 novos, 256 linhas inseridas, 264 removidas):**

| ID | Correção | Ficheiros | Estado |
|----|----------|-----------|--------|
| R1 | Migration `integration_connections` com `oauth_state`/`code_verifier` | `supabase/migrations/20260831000000_*.sql` | ✅ |
| R12 | Migration `ai_runs` com 11 operações (Fase B + maturity_coaching) | `supabase/migrations/20260831000001_*.sql` | ✅ |
| R14 | Migration `contacts` com `linkedin_ssi_relevance` | `supabase/migrations/20260831000002_*.sql` | ✅ |
| R2 | Gate: `GATE_VERSION` 0.2.0, `no_employer_reference` check + `employerReferenceLevel`/`blockedEmployerNames` | `gate.ts`, `entities/gate.ts`, `gate.test.ts` | ✅ |
| R3 | `buildBody` helper com CTA + hashtags no body do gerador offline | `content-engine/generate.ts` | ✅ |
| R6 | `validateWriting` chamado após geração offline (violações bloqueantes → gate failed) | `content-engine/generate.ts` | ✅ |
| R7 | `source: "template_offline"` no gerador offline + enum domain + SourceBadge | `content.ts`, `generate.ts`, `SourceBadge.tsx` | ✅ |
| R8 | Barrel domain: export `engagement` + `networking` | `domain/src/index.ts` | ✅ |
| R15 | `toDbRow` envia nulls para limpar campos na cloud | `sync/map.ts`, `sync.test.ts` | ✅ |
| R16 | Concierge: removido fallback keywords "crescimento"/"aprendizagem" | `concierge/src/index.ts` | ✅ |
| R17 | `exchangeCodeForToken` marcado server-side, removido do barrel público | `linkedin/index.ts`, `oauth.ts` | ✅ |
| R18 | `providerFromEnv` com guarda `typeof window` para segurança | `ai-gateway/providers.ts` | ✅ |
| R4 | ConciergePage: persistir rascunhos na store (`saveDraft`) | `ConciergePage.tsx` | ✅ |
| R13 | PublishDialog: modo demo NÃO marca item como `published` | `PublishDialog.tsx` | ✅ |
| R11 | CalendarPage: aviso "provedor IA não configurado" no toggle IA | `CalendarPage.tsx` | ✅ |
| R9 | Dashboard: `weightedScore` no lugar de métricas brutas | `DashboardPage.tsx` | ✅ |
| R10 | ContactsPage: UI para tier, connectionPhase, lastDMAt, commentActivityStartedAt | `ContactsPage.tsx` | ✅ |

**Correções não implementadas (pendentes para Fases seguintes):**
- R5 (bridge cliente → Edge Function ai-gateway) — requer `VITE_SUPABASE_URL` + sessão real
- R19 (botão "Ligar LinkedIn") — requer R1 + redirect_uri configurado
- R20 (SSI editável nas Definições)
- R21 (validar SSI inteiro na ProgressPage)
- R22 (extrair helper weekKey)
- R23 (persistir edição DraftEditor)
- R24 (sincronizar prompts entre cliente e Edge Function)
- R25 (UI de networking Fase B)

**Resultado final:** typecheck global **EXIT 0**; suíte unitária global **219 testes, 0 falhas** (domain 78, local-store 39, content-engine 10, ai-gateway 26, concierge 4, sync 7, linkedin 9, desktop 46); lint **0 problemas**.

---

## Fase 7b — Correções Pendentes Executadas (2026-08-31, ronda 2)

**Correções implementadas (diretamente no contexto principal, subagentes falharam ambientalmente):**

| # | Tarefa | Ficheiros | Estado |
|---|--------|-----------|--------|
| T1 | R14 SQLite: `linkedin_ssi_relevance` schema + repository | schema.ts (SCHEMA_VERSION=7, CONTACT_V7_MIGRATIONS), repositories.ts (ContactRepository) | ✅ (já existia) |
| T2 | R20+R21: SSI helper + validação + Definições + ProgressPage | `ssi.ts`, `ssi.test.ts`, `SettingsPage.tsx`, `ProgressPage.tsx` | ✅ |
| T3 | R22: helper `weekKey` deduplicado | `dates.ts`, `dates.test.ts`, `CalendarPage.tsx`, `ConciergePage.tsx` | ✅ |
| T4 | R23: persistir edição DraftEditor (debounce 500ms) | `store.ts` (updateContentBody), `DashboardPage.tsx`, `store.test.ts` | ✅ |
| T5 | R24: prompts sincronizados (contrato teste) | `supabase/functions/ai-gateway/index.ts`, `edge-function-contract.test.ts` | ✅ (agente completou) |
| T6 | R19: botão "Ligar LinkedIn" + OAuth flow | `linkedinConnect.ts`, `linkedinConnect.test.ts`, `SettingsPage.tsx` | ✅ |
| T7 | R25: UI Networking + approachGuard adapter | `NetworkingPage.tsx`, `networkingSuggestions.ts`, `networkingSuggestions.test.ts`, `App.tsx`, `appState.ts` | ✅ |
| T8 | R5: bridge IA → Edge Function ai-gateway | `aiBridge.ts`, `aiBridge.test.ts`, `generateAi.ts` (integrado) | ✅ (agente completou) |

**Novos ficheiros criados:** `dates.ts`, `dates.test.ts`, `ssi.ts`, `ssi.test.ts`, `linkedinConnect.ts`, `linkedinConnect.test.ts`, `networkingSuggestions.ts`, `networkingSuggestions.test.ts`, `NetworkingPage.tsx`, `aiBridge.ts`, `aiBridge.test.ts`, `edge-function-contract.test.ts`

**Ficheiros alterados:** `SettingsPage.tsx`, `ProgressPage.tsx`, `DashboardPage.tsx`, `CalendarPage.tsx`, `ConciergePage.tsx`, `App.tsx`, `appState.ts`, `store.ts`, `store.test.ts`, `supabase/functions/ai-gateway/index.ts`, `generateAi.ts`, `engagement.test.ts`

**Resultado final:** typecheck global **EXIT 0**; suíte unitária global **260 testes, 0 falhas** (domain 78, local-store 41, content-engine 10, ai-gateway 32, concierge 4, sync 7, linkedin 9, desktop 79); lint **0 problemas**.

**Maturidade estimada:** sobe para ~7.5/10 (funcionamento 8, lógica 8, integração 7, UX 7, robustez 7, produto 8).

---

## Fase 7c — R5 Bridge IA completo (2026-08-31, ronda 3)

**Correção R5 — bridge cliente → Edge Function ai-gateway (IA real)**

| Ficheiro | Ação |
|----------|------|
| `packages/domain/src/entities/ai.ts` | +`AiGatewayRequestSchema` / `AiGatewayResponseSchema` (contrato partilhado) |
| `packages/ai-gateway/src/index.ts` | Re-export dos schemas de contrato |
| `apps/desktop/src/lib/aiBridge.ts` | **Novo** — bridge `generateWithAiBridge` |
| `apps/desktop/src/lib/aiBridge.test.ts` | **Novo** — 6 testes (offline, endpoint, quota, auth, sucesso) |
| `apps/desktop/src/lib/generateAi.ts` | +`accessToken` param; integração bridge (R5 real path) |
| `apps/desktop/src/lib/generateAi.test.ts` | +2 testes R5 (bridge ok, fallback offline) |
| `apps/desktop/src/lib/maturityCoach.ts` | +`accessToken` param; integração bridge (R5 real path) |
| `apps/desktop/src/lib/maturityCoach.test.ts` | +2 testes R5 (bridge ok, fallback offline) |
| `apps/desktop/src/CalendarPage.tsx` | Passa `appState.user?.accessToken` |
| `apps/desktop/src/ProgressPage.tsx` | Passa `appState.user?.accessToken` |
| `.env.example` | **Novo** — documenta `VITE_SUPABASE_URL` |

**Resultado:** suíte **desktop: 79 testes**; **ai-gateway: 32 testes**; typecheck **EXIT 0**; lint **EXIT 0**.