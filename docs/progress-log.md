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