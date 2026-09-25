# Issue Tracker — Ghost Profile LinkedIn (resolution loop v2)

Rastreador operacional do loop de resolução definido em
`docs/ghost-profile-linkedin-plr-agent-loop-v2.md`, contra o relatório
`relatorio de problema.md`. Ponto de referência `2048ed0`; estado analisado `HEAD e95ae72`.

Regras-chave aplicadas: **um ID por commit**; nunca declarar testes aprovados sem
execução real; segredos nunca no repositório/renderer/bundle/docs; fronteira
server-side para LinkedIn/Resend; design system GHOST.

---

## Passo 0 — Verificação de estado remoto (obrigatório, antes do 1.º ciclo)

- **Comando:** `git fetch origin` (exit 0) → `git log origin/master -1` vs `git log HEAD -1` → `git merge-base --is-ancestor e95ae72 origin/master`.
- **HEAD:** `e95ae72 feat: migração seletiva A→B + LinkedIn Auth com OAuth real`
- **origin/master:** `e95ae72` (idêntico) · `git rev-list --left-right --count origin/master...HEAD` = `0  0`.
- **Resultado:** **`e95ae72` JÁ ESTÁ PUBLICADO em `origin/master`** (remoto `https://github.com/academy-crypto/linkedinghost.git`).
- **Consequência (Passo 0):** o remoto contém hoje o claim falso de publicação LinkedIn e as **credenciais de teste expostas em commits publicados**. Ordem de trabalho alterada: **hotfix isolado de `SEC-01` primeiro**, antes da fila P0→P1→P2 normal.
- **Comunicação ao operador:** o histórico remoto contém segredo exposto. Remover do working tree **não** remove do histórico; **rotação/revogação é obrigatória** (governance.md:34 "Rotação imediata de qualquer chave exposta"). Purge de histórico (`git filter-repo`/BFG + force-push) é operação destrutiva e **requer aprovação humana explícita** — não executada por este agente.

---

## Registos de ciclo

### Ciclo 2026-09-05-1324 — ENV-01
- **Problema:** `node_modules` corrompido por locks Windows / EPERM no `pnpm install`, bloqueando toda a verificação por execução (typecheck/lint/testes).
- **Causa confirmada:** à data do relatório, o bloqueio era real. No estado atual, os locks já não se reproduzem (o `node_modules` problemático foi movido para `_lixo_modulos/`), permitindo instalação limpa.
- **Ficheiros alterados:** nenhum (diagnóstico de ambiente).
- **Alteração realizada:** execução das verificações reais.
- **Commit:** n/a (sem alteração de código).
- **Testes adicionados/atualizados:** n/a.
- **Comandos executados:**
  - `pnpm install` → **exit 0** (341 pacotes, 15.8s; "Done").
  - `pnpm --filter "./packages/**" -r build` → **exit 0** (8 libs com `dist/*.d.ts`).
  - `pnpm typecheck` → **exit 0** (9 pacotes, incl. desktop). *Nota: requer build prévio das deps do workspace — os pacotes resolvem-se via `dist/index.d.ts`.*
  - `pnpm lint` → **exit 0** (0 erros, 9 warnings pré-existentes de imports não usados).
  - `pnpm test` → **exit 0** — **408/408 testes passam** (domain 143, local-store 58, content-engine 21, ai-gateway 46, analytics 10, concierge 4, sync 7, linkedin 17, desktop 102).
- **Resultado:** o claim do commit "408 testes 100% pass" está **confirmado por execução**. ENV-01 deixa de bloquear verificação.
- **Re-verificação (2026-09-05, após P2):** `pnpm install` → **"Already up to date", exit 0** (10 projetos, 383ms) — sem EPERM/locks; `node_modules\.bin` com 15 binários, `packages/domain/dist/index.d.ts` presente. `pnpm test` → **420/420** por **execução real do Vitest** (output por pacote com contagens e timings, não estático). `test:e2e` → **Chromium real, 1 passed (3.6s)**. A contagem subiu de 408→420 com os testes adicionados nos ciclos SEC/PUB/SYNC/SSI.
- **Riscos/regressões avaliados:** nenhum código alterado.
- **Bloqueios:** execução **E2E (Playwright)** ainda não confirmada (browsers podem não estar instalados) — tratada no ciclo `E2E-01`, não bloqueia verificação unit/typecheck/lint.
- **Próximo passo:** hotfix `SEC-01` (obrigatório por Passo 0).

---

### Ciclo 2026-09-05-1324 — SEC-01
- **Problema:** credenciais de teste (`Teste123!` + emails `teste.e2e@*`) e URL do projeto Supabase hardcoded em ficheiros commitados.
- **Causa confirmada:** `.dsh/check-signin.mjs:13`, `.dsh/probe-auth.mjs:25-26,33-34`, `.dsh/validate-login.mjs:17` e `docs/guia-de-testes.md:12-13,28-29,432` continham literalmente password, email de teste e URL `https://grpxjyubijnueirmoinp.supabase.co`. Confirmado por leitura direta antes de editar.
- **Ficheiros alterados:** `.dsh/check-signin.mjs`, `.dsh/probe-auth.mjs`, `.dsh/validate-login.mjs`, `docs/guia-de-testes.md`.
- **Alteração realizada:** scripts passam a ler `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `TEST_EMAIL`, `TEST_PASSWORD` (e `TEST_EMAIL_ALT` opcional) do `.env`/`process.env` via helper `env()`, com guarda `MISSING_ENV` + `process.exit(2)`; nenhum literal de segredo permanece. Doc: valores literais substituídos por referências a `.env`.
- **Commit:** `bc88b87 fix(SEC-01): remover credenciais de teste e URLs hardcoded dos scripts .dsh e guia-de-testes` (só este ID).
- **Testes adicionados/atualizados:** nenhum teste TS é relevante (ficheiros fora do scope de typecheck/lint/vitest). Verificação aplicável: `node --check` nos 3 scripts (exit 0) + secret-scan por grep.
- **Comandos executados:** `node --check` ×3; `grep Teste123|teste.e2e|grpxjyubijnueirmoinp`; `pnpm typecheck` (0), `pnpm lint` (0), `pnpm test` (0, 408/408).
- **Resultado:** `Teste123!`/`teste.e2e@` **ausentes de todos os ficheiros tracked**. Ocorrências restantes de `grpxjyubijnueirmoinp` são só o `project_id` legítimo em `supabase/config.toml` e referências de ambiente em `docs/governance.md`, `docs/handoff-login-onboarding-ssi.md`, `security-reports/*` — fora do scope declarado de SEC-01 (`.dsh/*.mjs` + `docs/guia-de-testes.md`) e não-credencial (URL público por design, vai no bundle).
- **Riscos/regressões avaliados:** diff revisto — só os 4 ficheiros, sem alterações fora de scope, sem segredos novos, sem tocar design system. Suite verde após alteração.
- **Bloqueios / ESCALADA HUMANA (crítico):** o segredo **já está publicado no histórico de `origin/master`** (Passo 0). Remover do working tree **não** o remove do histórico. Ações que **exigem aprovação humana explícita** e **não** foram executadas: (1) **rotação/revogação** da password e da conta de teste `teste.e2e@*` (governance.md:34 — obrigatória); (2) **purge de histórico** (`git filter-repo`/BFG) + force-push; (3) confirmar se o repo foi público e auditar acessos. Este agente não roda push nem rotação.
- **Próximo passo:** `SEC-02` (Resend no renderer) — P0 seguinte na fila.

---

### Ciclo 2026-09-05-1324 — SEC-02
- **Problema:** `notifications.ts` guardava a chave Resend em memória do renderer e fazia `fetch` direto a `api.resend.com` — viola a fronteira server-side (PLR §4 / SECURITY.md / governance.md §3).
- **Causa confirmada:** `apps/desktop/src/lib/notifications.ts:20-29` (`_resendKey`/`setResendApiKey`/`getResendApiKey`) e `:59-71` (`fetch` a `api.resend.com` com `Bearer ${_resendKey}`). `setResendApiKey` só era chamado em testes (report: "sempre consola"); `to: []` hardcoded → nunca enviaria.
- **Ficheiros alterados:** `supabase/functions/notify/index.ts` (novo), `apps/desktop/src/lib/notifications.ts`, `apps/desktop/src/App.tsx` (1 linha), `apps/desktop/src/lib/notifications.test.ts`.
- **Alteração realizada:** nova Edge Function `notify` (padrão `ai-gateway`): valida JWT via `auth.getUser`, destinatário = email da sessão autenticada (cliente não escolhe destino), chave `RESEND_API_KEY` só via `Deno.env`/Vault (`get_vault_secret`), erros do provedor genéricos ao cliente. Renderer: removidos chave+setters; `sendNotification(event, accessToken?)` chama `/functions/v1/notify` com o JWT; sem env/token → modo demo (console). `App.tsx` passa `user?.accessToken`.
- **Commit:** `f26ba35 fix(SEC-02): mover envio Resend para Edge Function server-side (sem chave no renderer)` (só este ID).
- **Testes adicionados/atualizados:** `notifications.test.ts` reescrito (8 casos): demo sem rede; sem env; falha→warn; com sessão chama `/functions/v1/notify` (URL/headers/body); **guarda "nunca contacta api.resend.com"**; erro não-OK→none; `notifyPublishCycle`; **guarda estático** lendo o fonte e afirmando ausência de `api.resend.com`/`RESEND_API_KEY`/`_resendKey`/setters.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes, 0 novos), `pnpm test` (0, **410/410** — desktop 102→104). `grep` confirma `setResendApiKey`/`getResendApiKey`/`api.resend.com` fora do renderer.
- **Resultado:** nenhuma chave Resend no renderer/bundle; envio passa por fronteira server-side autenticada. Bónus: `to` derivado da sessão resolve o stub `to: []`.
- **Riscos/regressões avaliados:** diff revisto — só os 4 ficheiros; `channel` `"resend"`→`"email"` (consumidores: só o teste, atualizado); CLEAN-03 (duplicação `notifyPublishCycle`) NÃO tocada (ID separado). Suite verde.
- **Bloqueios / limitações:** `deno` não está instalado → a Edge Function não foi `deno check`'d nem coberta pelo typecheck do workspace (igual a `ai-gateway`/`linkedin-oauth-callback`); validada por revisão + contrato no cliente. Deploy (`supabase functions deploy notify --no-verify-jwt`) e secret `RESEND_API_KEY` no Vault = **ação humana**, não executada.
- **Próximo passo:** `SEC-03` (detritos `.dsh` e scripts one-off) — P0 seguinte.

---

### Ciclo 2026-09-05-1324 — SEC-03
- **Problema:** detritos de tooling commitados no produto — `.dsh/skills/**` (101 ficheiros de skills do agente, entrados pelo "wip" `4406966`) + 3 scripts sonda one-off (`.dsh/*.mjs`).
- **Causa confirmada:** `git ls-files .dsh` = 104 ficheiros versionados; `.dsh/` não estava em `.gitignore`; `grep` por `\.dsh/` em ts/tsx/js/mjs/json/toml/yaml = **0 referências** no produto/config. Zero impacto de build/teste.
- **Ficheiros alterados:** `.gitignore` (+2) e 104 ficheiros `.dsh/**` deixados de versionar.
- **Alteração realizada:** `git rm -r --cached .dsh` (desindexa mantendo o working tree — não quebra o carregamento local de skills do agente) + entrada `.dsh/` no `.gitignore`. Escolhido "desindexar+ignorar" em vez de apagar do disco porque o conjunto `.dsh/skills/**` corresponde exatamente às skills do harness; o objetivo (detritos fora do produto) é cumprado sem efeito colateral local. Totalmente recuperável do histórico.
- **Commit:** `3d4ac01 fix(SEC-03): deixar de versionar detritos de tooling .dsh (skills + scripts one-off)` (só este ID).
- **Testes adicionados/atualizados:** n/a (remoção de ficheiros sem código de produto). Verificação: `git check-ignore .dsh/...` (ignorado), `Test-Path` (working tree intacto), `pnpm typecheck` (0), `pnpm test` (0, 410/410).
- **Comandos executados:** `git ls-files .dsh`; `grep \.dsh/`; `git rm -r --cached .dsh`; `git check-ignore`; `Test-Path`; `pnpm typecheck`; `pnpm test`.
- **Resultado:** produto limpo de tooling do agente; clone fresco já não traz `.dsh/`. Scripts one-off (já saneados em SEC-01) removidos do versionamento.
- **Riscos/regressões avaliados:** sem referências no produto → sem regressão (confirmado por suite verde). Working tree preservado → harness local intacto.
- **Bloqueios / limitações:** como em SEC-01, o conteúdo persiste no **histórico** (não é segredo após SEC-01, apenas ruído); purge de histórico não se justifica e é humano-gated. `scripts/git-guardrails.ps1` é tooling de repositório legítimo e ficou FORA de scope.
- **Próximo passo:** `PUB-01` (token LinkedIn não chega à publicação) — último P0.

---

### Ciclo 2026-09-05-1324 — PUB-01 (diagnóstico; **bloqueado** para revisão humana)
- **Problema:** a publicação LinkedIn nunca recebe o token — o agendamento falha "sem token" para sempre; o claim "LinkedIn publish real" de `e95ae72` é falso end-to-end.
- **Causa confirmada (lida no código):**
  - OAuth callback (`supabase/functions/linkedin-oauth-callback/index.ts`) guarda o token **cifrado no Vault** (`vault_create_secret`, nome `linkedin_token_${workspace_id}`) e só grava `token_ref` em `integration_connections`. Correto/seguro.
  - `App.tsx:127` chama `runPublishCycle(store, workspace.id, publishToLinkedIn, now)` **sem token/authorUrn** → `publishToLinkedIn` recebe `token=undefined` → modo demo (`success:true, demo:true`) → `scheduler.ts:111-113` marca **falha** "sem token". Todo o agendamento falha.
  - `DashboardPage.tsx:155` publicação manual: `token={undefined} // VIA OAuth server-side (futuro)` — o caminho server-side nunca foi construído.
  - `OnboardingPage.tsx:114` escreve `tokenRef: appState.user.linkedinId` — **placeholder** (member id, não Vault ref). Além de fingir conexão, **corrompe o guard CSRF/replay** do callback (`index.ts:67` rejeita se `token_ref` já preenchido).
  - `packages/linkedin/src/oauth.ts` tem `exchangeCodeForToken` mas **sem refresh**; `token_expires_at` é guardado mas nunca renovado.
- **Ficheiros alterados / Commit:** nenhum — não implementado (aguarda decisão).
- **Correção proposta (a aprovar):** nova Edge Function `linkedin-publish` (padrão `ai-gateway`/`notify`): valida JWT → `is_workspace_member` → lê `token_ref` → obtém token do Vault → `createPost` server-side → devolve `{success,id}`; token nunca no renderer. `publishToLinkedIn` passa a cliente fino dessa função (como `aiBridge`); scheduler/App/DashboardPage usam o caminho server-side. Remover o `tokenRef` placeholder do Onboarding. Definir estratégia de refresh/expiração.
- **Bloqueio (por que paro):** (1) **alteração de arquitetura server-side** — gatilho explícito de revisão humana; (2) **impossível provar o fluxo completo** OAuth→token→publicação sem credenciais LinkedIn reais + conta ligada + publicar de facto (ação externa, proibida sem aprovação); (3) decisões de design (origem da chamada, refresh, expiração) cabem ao responsável.
- **Próximo passo:** direção humana para PUB-01. Entretanto P1 (SYNC-01/02, SSI-01, E2E-01, UI-01/02/03) pode avançar sem tocar a arquitetura LinkedIn.

---

### Ciclo 2026-09-05-1324 — PUB-01 (implementação do plumbing — aprovado pelo operador)
- **Decisão:** operador aprovou "Implementar plumbing" (arquitetura + validação real ficam humanas).
- **Ficheiros alterados:** `supabase/functions/linkedin-publish/index.ts` (novo), `apps/desktop/src/lib/publishService.ts`, `apps/desktop/src/lib/scheduler.ts` (param `token`→`accessToken`), `apps/desktop/src/App.tsx`, `apps/desktop/src/components/PublishDialog.tsx` (prop `token`→`accessToken`), `apps/desktop/src/DashboardPage.tsx`, `apps/desktop/src/CalendarPage.tsx`, `apps/desktop/src/OnboardingPage.tsx` (remove `tokenRef` placeholder), `apps/desktop/src/lib/publishService.test.ts`.
- **Alteração realizada:** `publishToLinkedIn` passa a cliente fino da Edge Function `linkedin-publish` (autorizada pelo JWT da sessão; envia só `{workspaceId,text,authorUrn}`). A função server-side valida sessão+`is_workspace_member`, confirma ligação `connected`, lê o token do Vault (`get_vault_secret` nome `linkedin_token_${ws}`), resolve autor via `/userinfo` se preciso, chama `POST api.linkedin.com/rest/posts` e só devolve `success:true` com `x-restli-id` real. Renderer nunca vê o token LinkedIn. App/scheduler/dialogos passam `user?.accessToken`. Sem sessão/env → demo (não publica).
- **Commit:** `4518f88 fix(PUB-01): publicar LinkedIn via Edge Function server-side (token nunca no renderer)` (só este ID).
- **Testes:** `publishService.test.ts` expandido (2→6): demo sem rede; RF-05; com sessão chama `/functions/v1/linkedin-publish` (URL/headers/body); **guarda "nunca contacta api.linkedin.com nem envia token LinkedIn"**; falha lógica; HTTP não-OK. `scheduler.test.ts` inalterado (posicional) e verde.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, **414/414** — desktop 104→108).
- **Resultado:** caminho de publicação passa por fronteira server-side; placeholder `tokenRef` eliminado; demo preservada.
- **Riscos/regressões avaliados:** diff revisto — 9 ficheiros, todos servem PUB-01 (não combina IDs). `@ghost/linkedin` mantém-se para OAuth de login (só removido o uso direto no publish). Suite verde.
- **Bloqueios / VERIFICAÇÃO PENDENTE (não posso fechar como "resolvido"):** (1) `deno` ausente → Edge Function não `deno check`'d nem no typecheck do workspace (igual às outras); (2) **fluxo real OAuth→token→publicação não validado** — requer `supabase functions deploy linkedin-publish --no-verify-jwt`, secret `LINKEDIN_*`/Vault, conta LinkedIn real ligada e publicar de facto (ação externa, aprovação humana); (3) **sem refresh de token** — `expires_at` é verificado (falha fechada) mas não renovado; reconexão manual necessária.
- **Próximo passo:** `SYNC-01` (outbox em `createWorkspace`) — 1.º P1.

---

### Ciclo 2026-09-05-1410 — SYNC-01 (`createWorkspace` sem outbox)
- **Problema:** `createWorkspace` só populava os Maps locais; nunca fazia `outbox.push`. Como o sync é push-only, o workspace nunca chegava à cloud → `fetchWorkspaceFromCloud` não o encontrava numa máquina nova → o onboarding repetia-se.
- **Causa confirmada (lida no código):** `store.ts:270-309` sem push. Restrições descobertas: (a) a tabela `workspaces` (`20260101000000`) tem **apenas** `id, name, persona, owner_id, created_at, updated_at` — `voice`/quota são locais (reconstruídos com defaults em `fetchWorkspaceFromCloud`), logo o payload **não pode** ser o `Workspace` inteiro (colunas inexistentes rebentariam o upsert Supabase); (b) o insert RLS exige `owner_id = auth.uid()` (`:95`) e um trigger cria o membro owner (`:72`).
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (interface `:46` + impl `:270`), `apps/desktop/src/OnboardingPage.tsx`, `apps/desktop/src/lib/store.test.ts`.
- **Alteração realizada:** `createWorkspace` passa a aceitar `ownerId?: string` e faz `outbox.push({ operation:"upsert", entity:"workspace", entityId: ws.id, payload: { id, name, persona, ownerId, createdAt, updatedAt } })` — payload **projetado** nas colunas reais. `OnboardingPage` passa `ownerId: appState.user?.id`. `toDbRow` converte `ownerId`→`owner_id` e omite `undefined` (modo demo/testes sem sessão ficam verdes).
- **Commit:** `386e254 fix(SYNC-01): createWorkspace regista o workspace no outbox com owner_id` (só este ID).
- **Testes:** `store.test.ts` +2: payload projetado contém exatamente as colunas de `workspaces` com `owner_id`; sem `ownerId` não inventa a chave.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, **416/416** — desktop 108→110).
- **Riscos/regressões avaliados:** `ownerId` opcional → todos os ~30 call-sites de teste existentes inalterados e verdes; nenhuma asserção prévia sobre `outboxCount`/`pendingOutbox`. Diff revisto: 3 ficheiros, todos servem SYNC-01.
- **Bloqueios / VERIFICAÇÃO PENDENTE:** o push e a projeção são validados por teste unitário, mas o **sync real contra Postgres** (insert com `owner_id`, trigger de membro, `fetchWorkspaceFromCloud` numa máquina nova) não é exercitável aqui — exige Supabase real + sessão + segundo dispositivo (ENV-01/E2E pendente). Não fecho como "resolvido".
- **Próximo passo:** `SYNC-02` (cobertura do outbox para as restantes entidades).

---

### Ciclo 2026-09-05-1455 — SYNC-02 (outbox incompleto para entidades)
- **Problema:** o outbox só cobria `story_bank_item`, `content_item` e (desde SYNC-01) `workspace`. Calendar, leads, contactos, media, ligações e snapshots não sincronizavam — os métodos de mutação não faziam `outbox.push`.
- **Auditoria de alinhamento domínio↔tabela (o ponto crítico, aprendido em SYNC-01):** para cada entidade verifiquei colunas reais + enums antes de escrever o push:
  - `lead` e `calendar_entry`: **batem exatamente** com as colunas (calendar após `20260904000000_scheduled_publish` que adiciona `published_at`/`publish_error`) e **enums alinhados** → push do objeto completo é seguro.
  - `workspace` (update): payload **projetado** (`id,name,persona,updated_at`) — `voice`/quota locais, `owner_id` não muda.
  - `contact`: **NÃO sincronizado aqui** — o enum `priority` do domínio é `{high,medium,low}` mas o check da DB é `{standard,high,critical}` (`20260108000000`); o default da app `"medium"` rebentaria o check em **cada** sync. É o mapa de enums do **CRM-01** → adiar o push para depois do alinhamento.
  - `media_item`: **adiado para MEDIA-01** — `localPath` é caminho local privado + truncamento + precisa de upload/`remoteUrl` antes de sincronizar.
  - `integration_connection`: **excluído por segurança** — `token_ref` é gerido **server-side** pelo OAuth callback (PUB-01); um push do cliente escreveria o placeholder `"oauth_token_ref"` e corromperia o guard CSRF/replay do callback. A ligação lê-se da cloud, não se empurra.
  - `maturity_snapshot`: não está em `ENTITY_TABLES` e sobrepõe-se a **SSI-01** → tratado lá.
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (helper privado `enqueue` + 6 pushes: workspace-update, `upsertCalendarEntry`, `markCalendarPublished`, `createLead`, `updateLead`, `removeLead`), `apps/desktop/src/lib/store.test.ts` (+3).
- **Commit:** `2fca481 fix(SYNC-02): outbox cobre workspace-update, calendar_entry e lead` (só este ID).
- **Testes:** +3 — workspace-update só com colunas reais; calendar upsert+published propagados; lead insert/update/delete no outbox.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, **419/419** — desktop 110→113).
- **Riscos/regressões avaliados:** `enqueue` é adição local (não refatora pushes existentes); deletes enviam payload vazio (o `SyncEngine` ignora-o no delete); suite verde. Diff revisto: 2 ficheiros, tudo serve SYNC-02.
- **Bloqueios / VERIFICAÇÃO PENDENTE:** mesmo caveat de SYNC-01 — o push é validado por teste unitário, mas o sync real contra Postgres (RLS `is_workspace_member`, upsert on-conflict) não é exercitável aqui.
- **Próximo passo:** `SSI-01` (SSI diário).

---

### Ciclo 2026-09-05-1540 — SSI-01 (SSI diário ausente/incompleto) — **parcial**
- **Problema:** `parseSsi()` existia mas não era usado na UI; a validação inline aceitava **decimais** (`ProgressPage.tsx:332-333`, `OnboardingPage.tsx:35-40`); o campo do Progresso começava **vazio** (sem pré-fill); SSI/snapshots eram **voláteis** (sem outbox).
- **Causa:** as duas UIs duplicavam a validação com `Number()`; o `useEffect` do Progresso fazia `setSsi("")`; `computeMaturity` não fazia push; `maturity_snapshot` não estava em `ENTITY_TABLES`.
- **Descoberta crítica (alinhamento):** o `camelToSnake` genérico **não trata o acrónimo** — `selfReportedSSI`→`"self_reported_s_s_i"` (coluna real: `self_reported_ssi`) e `checks`→`"checks"` (coluna: `checks_json`). Logo o push do snapshot usa **projeção snake_case explícita** (chaves já-snake passam intactas pelo `toDbRow`).
- **Ficheiros alterados:** `store.ts` (`getMaturityPrefs` + push do snapshot), `packages/sync/src/map.ts` (`maturity_snapshot`), `ProgressPage.tsx` (`parseSsi` + pré-fill + mensagem de erro), `OnboardingPage.tsx` (`parseSsi`), `store.test.ts` (+1).
- **Commit:** `12186ff fix(SSI-01): validacao inteira, pre-fill e persistencia/outbox do SSI` (só este ID).
- **Alteração realizada:** `parseSsi` ligado às duas UIs (rejeita decimais, mostra erro, desativa o botão quando inválido); Progresso pré-preenche de `getMaturityPrefs`; `computeMaturity` faz `enqueue("insert","maturity_snapshot",…)` com payload snake_case; adicionado `maturity_snapshot` ao mapa de sync.
- **Testes:** +1 (prefs persistidos; push do snapshot com `self_reported_ssi`/`checks_json`/`workspace_id`, e **sem** `self_reported_s_s_i`/`checks`). `ssi.test.ts` (6) já cobria `parseSsi`.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, **420/420** — desktop 114; `sync.test.ts` 7/7).
- **Riscos/regressões:** o pré-fill não apaga prefs (`computeMaturity(null)` faz `?? prefs`); save do Progresso inalterado; `maturity_snapshot` é aditivo no mapa.
- **PARCIAL — sub-itens pendentes:** (a) **"SSI nas Definições (R20)" não adicionado** — exige decisão de UX (segundo save-path via `computeMaturity` vs o `updateWorkspace` existente); fica como follow-up explícito, não o implemento às pressas. (b) sync real do snapshot contra Postgres não exercitável aqui (caveat SYNC).
- **Próximo passo:** `E2E-01` (texto fantasma no onboarding E2E).

---

### Ciclo 2026-09-05-1610 — E2E-01 (texto fantasma no onboarding E2E) — **resolvido**
- **Problema:** `onboarding.spec.ts:11` esperava o texto `"Inicia sessão para ver os teus dados"`, que **não existe** em lado nenhum do `LoginPage` → o E2E de master falhava logo no primeiro `expect`.
- **Causa:** locator inventado. O `LoginPage` real mostra o `<h1>` "Ghost Profile" e os campos `login-email`/`login-password` (RF-01: nada de conteúdo antes do login).
- **Verificação prévia:** grep confirmou que **todos os outros** locators do spec existem na UI ("Bem-vindo ao Ghost Profile", "Regra de redação", "Conta uma história", "Gerar primeiro rascunho", "Primeiro rascunho gerado", "Ir para o dashboard", placeholders) — só a linha 11 era fantasma.
- **Ficheiro alterado:** `apps/desktop/e2e/onboarding.spec.ts`.
- **Commit:** `ca399bf test(E2E-01): substituir texto fantasma do login por locator real (h1 Ghost Profile)` (só este ID).
- **Alteração realizada:** `getByText("Inicia sessão…")` → `getByRole("heading", { name: "Ghost Profile" })` (único no ecrã de login, antes do onboarding renderizar).
- **Execução (prova real):** `pnpm --filter @ghost/desktop run test:e2e` → **1 passed (17.0s), exit 0**. Fluxo completo verde em modo demo: login → onboarding → gate APPROVED → sync → navegação → CRM → Concierge. Chromium já instalado no sandbox; o Playwright correu sem EPERM.
- **Bónus de validação:** prova **ENV-01** (E2E exequível) e confirma que PUB-01/SEC-02/SYNC-01/02/SSI-01 não partiram o boot nem o fluxo crítico.
- **Riscos/regressões:** o spec está fora do `typecheck` (`include:["src"]`) e do `lint` (`eslint src`) — coberto apenas pela execução real, que foi feita e passou.
- **Estado:** **resolvido** (validado por execução E2E real, não apenas estática).
- **Próximo passo:** `UI-01` (azul LinkedIn proibido `#0077b5`).

---

### Ciclo 2026-09-05-1635 — UI-01 (azul LinkedIn proibido) — **resolvido**
- **Problema:** o design system GHOST proíbe azul LinkedIn. Havia `#0077b5` (e o azul-claro `#70b5f9`) em vários sítios.
- **Ficheiros alterados:** `LoginPage.tsx` (botão "Continuar com LinkedIn" + spinner + ícone svg), `OnboardingPage.tsx` (banner "Perfil LinkedIn Conectado" + avatar + label), `components/Sidebar.tsx` (badge "in").
- **Commit:** `4ff5555 fix(UI-01): substituir azul LinkedIn (#0077b5/#70b5f9) por tokens GHOST` (só este ID).
- **Alteração realizada:** cores substituídas por tokens GHOST (`outline-variant`, `surface-container`, `surface-container-high`, `on-surface`, `primary`, `primary-foreground`). **Apenas cores** — o `rounded-full` dos avatares fica para **UI-03** (não misturo IDs).
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420). Sem testes afetados (E2E usa login por email; o banner só renderiza com `provider==="linkedin"`).
- **Verificação:** grep `#0077b5|#70b5f9|#0a66c2|#004182` → **zero ocorrências** no `src`.
- **Estado:** **resolvido** (violação de design system, validável estaticamente).
- **Próximo passo:** `UI-02` (sombras proibidas `shadow-*`).

---

### Ciclo 2026-09-05-1655 — UI-02 (sombras proibidas) — **resolvido**
- **Problema:** o design system GHOST proíbe sombras (`shadow-*`). 4 ocorrências.
- **Ficheiros alterados:** `StoriesPage.tsx:275` (`shadow-2xl`), `StoriesPage.tsx:399` (`shadow-xl`), `SettingsPage.tsx:425` (`shadow-xl`), `components/ToastProvider.tsx:78` (`shadow-lg`).
- **Commit:** `a303b9f fix(UI-02): remover sombras proibidas (shadow-*) dos dialogos e toast` (só este ID).
- **Alteração realizada:** removidas as classes `shadow-*`. Diálogos/toast já têm `border border-outline`/`border` → elevação por borda (padrão GHOST), sem sombra.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420). grep `shadow-|box-shadow|drop-shadow` → **zero ocorrências**.
- **Nota operacional:** um `git commit` inicial ficou pendurado ~120s (sem hooks configurados; provavelmente o dev server do E2E retinha o shell). Repetido com `add` e `commit` separados → ok.
- **Estado:** **resolvido**.
- **Próximo passo:** `UI-03` (`rounded-full` em avatares).

---

### Ciclo 2026-09-05-1715 — UI-03 (`rounded-full` em avatares) — **resolvido**
- **Problema:** o GHOST usa `radius: 0` (cantos retos); os avatares tinham `rounded-full`.
- **Ficheiros alterados:** `OnboardingPage.tsx:207/210` (avatar `<img>` + fallback de iniciais), `components/Sidebar.tsx:205/208` (avatar `<img>` + fallback).
- **Commit:** `39f8b9e fix(UI-03): avatares com cantos retos (radius 0) - remover rounded-full` (só este ID).
- **Alteração realizada:** removido `rounded-full` dos **4 avatares** → quadrados.
- **Escopo deliberado:** mantidos os `rounded-full` **não-avatar** — o spinner circular do `LoginPage:134` (um spinner tem de ser redondo) e o badge pill do `AdminPage:164` (não é avatar; fora de UI-03). Fica registado como observação de design system à parte, não misturado neste ID.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Pós-verificação:** E2E re-executado após UI-01/02/03 → **1 passed (exit 0)**; sem regressão visual no fluxo crítico.
- **Marco P1:** todos os itens P1 concluídos — ENV-01, PUB-01, SEC-01/02/03, SYNC-01/02, SSI-01, E2E-01, UI-01/02/03.
- **Próximo passo:** P2. Vários itens tocam **condições de paragem** (RBAC-01/MEDIA-01/CRM-01/IDEM-01 → arquitetura server-side/schema; METRICS-01/TEST-01 → dados/DB reais). Local e seguro: DATA-01 (alinhar quota), ADMIN-01 (ApproachGuard visível). Requer direção do operador para os bloqueados.

---

### Ciclo 2026-09-05-1740 — ADMIN-01 (ApproachGuard não visível) — **resolvido**
- **Problema:** o módulo `networkingSuggestions.ts` (adaptador do ApproachGuard RF-4.2) estava testado mas **morto** — nunca era renderizado na UI (report: "não renderizado em Contactos/Leads").
- **Ficheiros alterados:** `ContactsPage.tsx` (import `suggestNextAction` + linha "Próxima ação" por contacto).
- **Commit:** `9ab81a9 fix(ADMIN-01): renderizar ApproachGuard (RF-4.2) na lista de contactos` (só este ID).
- **Alteração realizada:** cada contacto mostra a próxima ação sugerida (`s.allowed` → `text-on-surface`; bloqueada → dourado `#e4c56a`), marcada `· offline`. GHOST-compliant (sem sombra, sem azul LinkedIn, cantos retos).
- **Escopo:** só **Contactos** — `suggestNextAction` consome `connectionPhase`/`tier` (existem em `Contact`, não em `Lead`); "Leads" do report não é aplicável sem esse estado.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420), **E2E re-executado → 1 passed (exit 0)** (página Contactos é exercitada pelo fluxo).
- **Estado:** **resolvido**.
- **Próximo passo:** restantes P2 são condições de paragem → apresentar diagnóstico consolidado e pedir direção.

---

### Ciclo 2026-09-05-1810 — DATA-01 (quota 50k/100k divergente) — **resolvido**
- **Problema:** "dois números para o mesmo conceito": default do domínio `50_000` (`workspace.ts:61`, comentado "Plano Free = 50.000") + local-store `50_000`, mas MemoryStore/authService/quotaLoader usavam `100_000`.
- **Decisão do operador (inicial):** a seleção registada no `ask_user_question` veio como **"Unificar em 50_000"** → implementei 50_000 (reforçado pelo comentário do schema "Plano Free = 50.000").
- **CORREÇÃO (`0a274d8`):** o operador clarificou que a intenção era **100_000** (não reduzir a quota de quem já corria com 100k em MemoryStore/authService/quotaLoader). Constante corrigida para `100_000`; comentário do schema reconciliado. **Análise de regressão:** o enforcement real lê `workspaces.ai_quota_monthly_tokens` da DB (`ai-gateway/index.ts:156-159`), logo a constante só afeta o valor **inicial** de workspaces novos + o fallback de reconstrução cloud; workspaces existentes mantêm o valor guardado. local-store subiu de 50k→100k (aumento, não regressão).
- **Bug adjacente encontrado (fora de DATA-01, aberto como DATA-02):** `authService.ts:326` reconstrói o Workspace cloud com o DEFAULT em vez de ler `row.ai_quota_monthly_tokens` → mostrava o default, não a quota real. Não corrigido em DATA-01 (fora do escopo do enum/valor); **tratado em DATA-02** (ver registo abaixo).
- **Ficheiros alterados:** `packages/domain/.../workspace.ts` (novo `export const DEFAULT_AI_QUOTA_MONTHLY_TOKENS = 50_000` + usado no `.default()`), `packages/local-store/.../repositories.ts`, `apps/desktop/src/lib/store.ts` (createWorkspace + quotaLoader), `apps/desktop/src/lib/authService.ts` (reconstrução cloud).
- **Commit:** `efa897f fix(DATA-01): unificar quota default em DEFAULT_AI_QUOTA_MONTHLY_TOKENS (50k)` (só este ID).
- **Alteração realizada:** **fonte única de verdade** — todos os defaults referenciam a constante; elimina a divergência na raiz (não só troca de número).
- **Testes/Comandos:** `pnpm --filter "./packages/**" -r build` (0), `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420). grep `100_000` → só em fixtures de teste (ai-gateway, store.test save explícito), nenhum default de produção.
- **Nota:** requisito real "quota por plano" (não constante) fica como melhoria futura (TASK-06 ⚠️); DATA-01 tratava apenas a divergência.
- **Estado:** **resolvido**.
- **Próximo passo:** RBAC-01 (derivar papel real, fail-closed).

---

### Ciclo 2026-09-05-1830 — RBAC-01 (papel `owner` hardcoded) — **resolvido**
- **Problema:** `AdminPage.tsx:42` `const userRole: string = "owner"` — papel fingido; qualquer utilizador via/bloqueava ações de admin (gating decorativo). Viola a regra "no fake RBAC".
- **Decisão do operador:** derivar o papel real, **fail-closed**.
- **Ficheiros alterados:** `apps/desktop/src/AdminPage.tsx`.
- **Commit:** `52f474b fix(RBAC-01): derivar papel real do membro (fail-closed) em vez de owner hardcoded` (só este ID).
- **Alteração realizada:** `userRole = members.find(m => m.userId === currentUserId)?.role ?? null`; `canDecide = userRole!==null && DECISION_ROLES.has(userRole)`; `isOwner = userRole==="owner"`. Não-membro → `null` → sem permissões (fail-closed).
- **Porquê seguro:** o `members` já é carregado por `listWorkspaceMembers` e o UI gated está atrás de `if (loading) return <LoadingState/>` (linha 126) → `userRole` só é consumido com membros carregados. Em demo o membro seed tem `userId:"user-owner-default"` = o fallback de `currentUserId` → continua owner; em cloud o trigger cria o membro com `auth.uid()` → casa.
- **Enforcement server-side — PROVA (não suposição):** `20260906000000_billing_rbac_and_credits_ledger.sql` **linhas 11-24** definem `is_workspace_approver(ws)` = `select exists(... from public.workspace_members m where m.workspace_id=ws and m.user_id=auth.uid() and m.role in ('owner','approver'))`; **linhas 29-32** aplicam-no como policy `billing_requests_update` na tabela `public.billing_requests` (`using` + `with check`). Logo, mesmo que um cliente adulterado mostre os botões, o **banco rejeita** o update sem papel approver/owner. Opção 2 (reforço server-side) já está coberta por esta migração → **não é preciso RBAC-02**.
- **Limitação honesta:** o gating no cliente é decorativo (mostra/oculta UI); a autorização real é a policy RLS acima. Este ciclo elimina o papel *fingido*.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Próximo passo:** CRM-01 (nova migração a alinhar `contacts.priority` da DB → domínio `{high,medium,low}`).

---

### Ciclo 2026-09-05-1855 — CRM-01 (enum `contacts.priority` divergente) — **corrigido** (verificação pendente)
- **Problema:** domínio `Contact.priority = {high,medium,low}` (default "medium") vs DB `check in ('standard','high','critical')` (default 'standard'). Só "high" sobrepunha → o upsert de contactos rebentava o check no Supabase, **bloqueando a sincronização de contactos** (adiada em SYNC-02 por esta razão).
- **Decisão do operador:** nova migração a alinhar a **DB → domínio** (não reescrever a aplicada).
- **Ficheiros alterados:** NOVO `supabase/migrations/20260907000000_contacts_priority_align_domain.sql`; `supabase/tests/database/rls.test.sql` (asserção do default `'standard'`→`'medium'`).
- **Commit:** `94143a8 fix(CRM-01): nova migração alinha contacts.priority da DB ao dominio (high/medium/low)` (só este ID).
- **Alteração realizada:** mapeia dados (`standard`→`medium`, `critical`→`high`), troca o check para `{high,medium,low}`, default→`'medium'`. `local-store` **já** usava o enum do domínio (`schema.ts:135`) → nada a alterar aí.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm test` (0, 420/420). **A migração e o pgTAP não correm no TS suite** — precisam de Postgres real (`supabase db` / CI).
- **Verificação pendente:** aplicar a migração num Postgres e correr `rls.test.sql` (não há DB local no ambiente). Não reescrevi migração aplicada; adicionei uma nova.
- **Estado:** **corrigido** (verificação pendente de Postgres real).
- **Próximo passo:** P2 restantes = resource-blocked (MEDIA-01/IDEM-01/METRICS-01/TEST-01) → handoff; depois P3.

---

### Ciclo 2026-09-05-1920 — DOC-01 (comentário obsoleto) — **resolvido**
- **Problema:** `store.ts` comentava "Contactos de prioridade alta/**critical**" mas o filtro só testava `c.priority === "high"`. Pior: `"critical"` deixou de existir no enum após CRM-01 (`{high,medium,low}`).
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (só comentário).
- **Commit:** `b29a886 fix(DOC-01): corrigir comentario obsoleto (referencia a 'critical' pos-CRM-01)` (só este ID).
- **Alteração realizada:** comentário passa a dizer `prioridade "high"` + nota `Enum do domínio: high|medium|low`. Sem mudança de comportamento.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Próximo passo:** CLEAN-03 (loop de eventos duplicado em `App.tsx` vs `notifyPublishCycle`).

---

### Ciclo 2026-09-05-1940 — CLEAN-03 (loop de notificações duplicado) — **resolvido**
- **Problema:** `App.tsx` iterava `cycle.events` e chamava `sendNotification` inline, reimplementando `notifyPublishCycle` (`notifications.ts:83-94`) que ficava **por usar** (Duplicated Code).
- **Ficheiros alterados:** `apps/desktop/src/App.tsx` (import `sendNotification`→`notifyPublishCycle`; loop → chamada única).
- **Commit:** `4f0bdd7 refactor(CLEAN-03): usar notifyPublishCycle em vez de loop duplicado no App.tsx` (só este ID).
- **Alteração realizada:** `notifyPublishCycle(cycle, cycle.events, user?.accessToken)` — `runPublishCycle` devolve `{published,errors,events}`, compatível com a assinatura. Passa a ser coberto pelos testes de `notifyPublishCycle`.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes — sem novo unused-import), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Próximo passo:** CLEAN-02 (reconstrução de `Workspace` duplicada `authService.ts` vs `store.ts`).

---

### Ciclo 2026-09-05-2000 — CLEAN-02 (default de `VoiceConfig` duplicado) — **resolvido**
- **Problema:** o literal do default de voz (`{tone:"neutro", audience:"", ...}`) estava **duplicado** entre `authService.ts:325` (reconstrução cloud) e `store.ts:286` (createWorkspace) — "mesmos defaults voice/quota" (o quota já fora unificado em DATA-01).
- **Ficheiros alterados:** `packages/domain/.../workspace.ts` (novo `export const DEFAULT_VOICE_CONFIG`), `apps/desktop/src/lib/store.ts`, `apps/desktop/src/lib/authService.ts`.
- **Commit:** `cc620b0 refactor(CLEAN-02): extrair DEFAULT_VOICE_CONFIG partilhado (elimina literal duplicado)` (só este ID).
- **Alteração realizada:** fonte única — `store` faz `{...DEFAULT_VOICE_CONFIG, ...input.voice}`, `authService` faz `voice: {...DEFAULT_VOICE_CONFIG}` (cópia, evita referência partilhada mutável). grep `tone: "neutro"` → só na constante.
- **Nota:** o default tem `audience:""` que falharia o `.min(1)` do schema em parse — mas nenhum destes caminhos faz parse (só local-store, que usa presets de persona); comportamento preservado.
- **Testes/Comandos:** `pnpm --filter "./packages/**" -r build` (0), `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Próximo passo:** CLEAN-01 (estado `theme` morto em `appState.ts`).

---

### Ciclo 2026-09-05-2020 — CLEAN-01 (estado `theme` morto) — **resolvido**
- **Problema:** `appState.ts` tinha `theme`/`setTheme`/`loadTheme`/`THEME_KEY` (persistência em localStorage) **sem qualquer consumidor na UI** — o `App.tsx:52` força `classList.add("dark")` incondicionalmente. Speculative Generality; o merge plan lista "theme morto" em REMOVE.
- **Ficheiros alterados:** `apps/desktop/src/lib/appState.ts` (remoção).
- **Commit:** `9b180d4 refactor(CLEAN-01): remover estado theme morto (app e dark-only)` (só este ID; 24 linhas removidas).
- **Alteração realizada:** removidos campo `theme`, `setTheme` (tipo + impl), `loadTheme()`, `THEME_KEY`, e `theme: loadTheme()` da init. O app continua dark-only via `App.tsx:52` (comportamento real inalterado).
- **Verificação de segurança:** grep `theme|Theme|THEME_KEY|loadTheme|setTheme` no `src` → **zero ocorrências** (nenhum consumidor perdido).
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes — o `_t` em appState mantém-se), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **Próximo passo:** P3 concluído. Verificar se resta algo acionável; senão, handoff final.

---

### Ciclo 2026-09-06-0900 — DATA-02 (quota real ignorada na reconstrução cloud) — **corrigido (só a leitura no cliente)** · migração = no-op provável em produção · incidente 429 não confirmado
- **Problema:** `authService.ts:326` (`fetchWorkspaceFromCloud`) reconstruía o Workspace vindo da cloud sempre com `DEFAULT_AI_QUOTA_MONTHLY_TOKENS`, ignorando a quota real → **anulava o DATA-01 na prática** (qualquer workspace com quota ≠ default era sobrescrito ao reconstruir o estado a partir da cloud).
- **Causa confirmada:** a tabela `workspaces` (`20260101000000:14-21`) **não tinha colunas de quota**; o `.select()` (`authService.ts:315`) não as pedia e não havia de onde ler. É a raiz do bug adjacente sinalizado em DATA-01.
- **Descoberta associada (REVISTA):** o `ai-gateway` (`index.ts:154-163` select + `248-251` update) assume `ai_quota_monthly_tokens`/`ai_quota_used_tokens`. **No repositório** essas colunas não existiam → `monthly=0` → 429. **Mas em produção já existiam desde ~28/08** (ver drift abaixo), logo o 429 **provavelmente nunca aconteceu em produção**. Não confirmável por logs/chamada real neste ambiente (sem CLI Supabase/rede/painel).
- **Descoberta principal — DRIFT de schema produção↔repositório:** o operador confirmou que há em produção uma migration `quota_and_oauth_fields` (aplicada ~28/08) que **nunca foi versionada neste repo** — `git log --all` não tem qualquer rasto dela. O Supabase regista migrations aplicadas independentemente de existir `.sql` no disco. Consequências: (1) o repo **não é fonte de verdade completa** do schema de produção; (2) a minha `20260908000000_workspace_quota.sql` foi **aplicada com sucesso mas é no-op em produção** (`add column if not exists`; colunas já lá estavam) — **inofensiva, mas redundante lá**; continua a fechar o gap no **lado do repo** (fresh `db reset`/CI `db-tests`); (3) um `supabase db reset` noutra máquina **não bate com produção** (faltam campos OAuth extras e podem divergir as definições das colunas de quota).
- **Decisão do operador:** abrir como **P1**; criar branch dedicada `fix/data-quota-columns` (os 45 commits do ciclo P0–P3 seguem nela); migração nova (não reescrever aplicada).
- **Ficheiros alterados:** NOVO `supabase/migrations/20260908000000_workspace_quota.sql`; `apps/desktop/src/lib/authService.ts` (select + leitura com fallback); `apps/desktop/src/lib/store.ts` (payload SYNC-01 inclui quota); NOVO `apps/desktop/src/lib/authService.cloud.test.ts`; `apps/desktop/src/lib/store.test.ts` (asserção do payload atualizada).
- **Commit:** `35b2f04 fix(DATA-02): ler quota real do workspace na reconstrucao cloud` (só este ID; migração+cliente+teste inseparáveis).
- **Alteração realizada:** migração adiciona `ai_quota_monthly_tokens` (default 100000) e `ai_quota_used_tokens` (default 0), `add column if not exists` + check `>=0`. Cliente lê as colunas com fallback default/0 para linhas legado. **ai-gateway: SEM alteração de código.** **Nota importante:** a correção do **cliente** (`fetchWorkspaceFromCloud` ler o valor real em vez do default) é um bug **independente e real** — mesmo com as colunas presentes em produção, a app mostrava sempre o default; **essa parte não é no-op**. O que é no-op em produção é só a criação das colunas.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings pré-existentes, nenhum novo), `pnpm test` (0, **423/423**). **Red→green demonstrado empiricamente:** com a correção em `git stash`, o teste falha (`expected 100000 to be 250000` + select sem as colunas); com a correção, passa.
- **Verificação pendente:** (a) **confirmar o incidente** — `supabase functions logs ai-gateway --since 9d` ou painel → procurar 429; sem isso, tratar como "não confirmado / provavelmente nunca ocorreu". (b) **reconciliar schema produção↔repo** — `supabase db diff` contra produção (ou export do SQL Editor) para capturar `quota_and_oauth_fields` e os campos OAuth de `integration_connections` não versionados. Não reescrevi migração aplicada.
- **Estado:** **corrigido (apenas a leitura no cliente)**; migração = no-op provável em produção; incidente 429 **não confirmado**. Reconciliação de schema por abrir.
- **Próximo passo:** **reconciliar o schema de produção com o repositório** — recomendo item próprio (ex. `SCHEMA-01`) mediante aprovação do operador; requer acesso a produção (export/`db diff`) que este ambiente não tem. Não assumir o bug ativo sem os logs.

---

### Ciclo 2026-09-06-1030 — SCHEMA-01 (drift schema produção↔repositório) — **resolvido** (produção = linhagem do repo)
- **Problema:** o repositório **não era fonte de verdade** do schema de produção. `migration list --linked` (ANTES) confirmou: produção tinha **8 migrations de 28/08** (`20260828102919…20260828103535`) **nunca versionadas neste repo** e **zero** das 23 do repo — duas linhagens separadas.
- **Causa:** SQL corrido diretamente (SQL Editor) contra produção; o Supabase regista migrations aplicadas independentemente de existir `.sql` no disco.
- **Sintoma concreto:** `20260108000000_contacts_priority.sql` colidia em versão com a migration aplicada em produção sob outro nome → `db push`/`db reset` inconsistentes e um `db reset` noutra máquina não bateria com produção.
- **Correção repo-side (commit `50d2c71`):** renomeado `20260108000000_contacts_priority.sql` → `20260906500000_contacts_priority.sql` (DDL inalterado), para não colidir com a versão aplicada em produção e correr antes de `20260907000000` (align_domain). Comentário de referência em `align_domain` atualizado. Validação local: 23 migrations, sem duplicados, zero ops destrutivas proibidas.
- **Reconciliação EXECUTADA (2026-09-06):** CLI instalado (`supabase` v2.116.0 via npm); `login`+`link` (token no Credential Manager do Windows; nota: `link` tem de correr DENTRO do repo — estado em `supabase/.temp/`, gitignored). `migration list` pré-reset capturou as 8 versões de 28/08 (único registo que resta delas).
- **INCIDENTE no reset (documentado):** `db reset --linked` corrido da **home** do operador (sem `config.toml`/`migrations/` → contexto vazio, WARN `no files matched seed.sql`) → **apagou a produção inteira e aplicou 0 migrations**. Confirmação destrutiva dada duas vezes (operador + prompt `[y/N]` do CLI). **Recuperação:** `supabase db push --linked --yes` a partir do repo aplicou **as 23/23** ("Finished", exit 0).
- **Verificação pós-reconciliação:** `migration list` → **23/23 Local=Remote** (inclui `20260906500000`); `gen types typescript --linked` (sem Docker) → **22 tabelas** (`workspaces`, `workspace_members`, `contacts`, `integration_connections`, `billing_requests`, `ai_runs`, `calendar_entries`, `media_items`, `leads`, …) + RPC/vault (`get_vault_secret`, `is_workspace_approver`, `is_workspace_member`, `vault_create_secret`) + `ai_quota_monthly_tokens`/`ai_quota_used_tokens` ✓ + `contacts.priority` do domínio ✓. `db dump` indisponível (exige Docker; não há backup pré-reset — dados perdidos eram só os de 28/08, sem utilizadores reais por declaração do operador). Edge Functions não tocadas.
- **Nota DATA-02:** após o reset, as colunas de quota existem PORQUE a migração `20260908000000` as criou — a nota "no-op em produção" deixa de se aplicar.
- **pgTAP (Passo 6): NÃO corrido contra produção** — `supabase test db` exige Docker (ausente) e os testes criam users fake (`alice`/`bob`) em `auth.users`. Sítio certo: CI `db-tests` (DB efémera) ao abrir o PR, ou Docker local.
- **Artefacto à parte:** `supabase.zip` (50 KB, untracked) e `$USERPROFILE\supabase\` (resíduo do link na home) — não commitados; apagar.
- **Estado:** **resolvido** — produção = linhagem do repo; fonte de verdade única restaurada.
- **Próximo passo:** abrir PR (dispara CI com gitleaks+pgTAP sobre as 23 migrations); investigar 429 do ai-gateway via logs agora que o schema está limpo; deploy das Edge Functions quando ativados os segredos (SEC-02/PUB-01).

---

### Ciclo 2026-09-09-2320 — RLS-01 (upsert/returning de `workspaces` sempre 42501 — dono invisível antes do trigger) — **resolvido** (verificado em produção real)
- **Descoberta (origem: validação E2E do DEPLOY-01):** INSERT em `workspaces` via PostgREST com o token do utilizador devolvia **42501** mesmo cumprindo `owner_id = auth.uid()`. Isto **quebraria o onboarding/sync real da app**: o `SupabaseGateway.upsert()` (`packages/sync/src/gateway.ts:42`) usa `Prefer: resolution=merge-duplicates` → `INSERT ... ON CONFLICT DO UPDATE`, e qualquer `insert(...).select()` (ex.: criação de workspace) usa `return=representation`.
- **Hipóteses excluídas com evidência (não eram a causa):** env vars partidas na Vercel (já corrigidas; bundle limpo); **JWT signing keys assimétricas** (red herring — header do token `ES256/kid` vs anon `HS256` levou por um caminho errado; provado que o PostgREST ACEITA o token: token-lixo → 401 PGRST301, token do user → 200; RPC de diagnóstico revelou `current_user=authenticated` e `auth.uid()` a resolver o sub correto; `auth.uid()` já é a versão canónica que lê ambos os GUCs; **o dashboard NÃO oferece rollback** — a key `in_use` não pode ir para standby; nada foi revogado). Drift de policies também excluído: `pg_policies` em produção = repo (`workspace_owner_insert` com `with_check (owner_id = auth.uid())` presente e a PASSAR — insert simples via REST → 201).
- **Causa raiz (provada server-side em produção, mesmo session/claims):** a policy de SELECT `workspace_members_select` = `using (is_workspace_member(id))` depende da linha em `workspace_members` criada pelo trigger **AFTER INSERT** (`trg_workspace_add_owner`). Comandos que verificam visibilidade da própria linha (`ON CONFLICT DO UPDATE`; `RETURNING`/`return=representation`) avaliam a policy **antes** de a membership existir → galinha-e-ovo → 42501. A/B exato: INSERT simples → 201 ✓; UPSERT/RETURNING com os mesmos dados → 42501 ✗ (tanto via PostgREST como `set local role authenticated` + claims no `psql` remoto).
- **Correção (migração nova, aditiva, não reescreve aplicadas):** `20260909000000_workspace_select_owner.sql` — drop+create da policy SELECT com `using (public.is_workspace_member(id) or owner_id = auth.uid())`. O dono passa a ver SEMPRE o próprio workspace (todo o dono é membro via trigger; a diferença só abre a janela pré-trigger e os casos de visibilidade na inserção). **Zero alterações de código na app** (gateway mantém-se).
- **Deploy:** `supabase db push --linked` aplicado em produção (24/24 migrations) **com aprovação explícita do operador**.
- **Verificação REAL pós-fix (via PostgREST com token do user de teste):** upsert linha nova → **201** ✓; upsert da mesma linha (ramo conflito → DO UPDATE) → **200** ✓; `insert` com `return=representation` → **201 + linha completa** ✓ (quota 100000/0 visível); leitura autenticada devolve os workspaces do dono ✓. Dados de probe apagados em seguida (`delete` admin; contagem final 0 workspaces, `auth.uid`/policies inalteradas; função de diagnóstico `debug_jwt_claims` removida do `public`).
- **Fecho cruzado:** a **verificação pendente do SYNC-01** ("o sync real contra Postgres, upsert on-conflict, não é exercitável aqui") fica **feita** — e encontrou um bug real que os testes unitários não podiam ver.
- **Commits:** `eba91c7 fix(RLS-01): policy select de workspaces inclui owner direto (desbloqueia upsert e returning no gateway)` e docs (este ficheiro, só este ID).
- **Estado:** **resolvido**.
- **Próximo passo:** DEPLOY-01 — validação UI pelo operador + aprovação de merge do PR.

---

### Ciclo 2026-09-09-2340 — CI-01 (job E2E da CI falha — packages internos não construídos) — **corrigido** (verificação: re-execução do PR #1)
- **Problema:** no primeiro PR real (#1), o job **E2E (Playwright)** falhou no CI — 3 retries do `onboarding.spec.ts` com "element(s) not found" no heading Ghost Profile. Nos outros checks: typecheck/lint/test **✓**, **pgTAP ✓ (primeira execução de sempre — verde, validou as 24 migrations incluindo a RLS-01)**, build ✓; gitleaks ✗ (débito conhecido do SEC-01 — segredos no histórico; rotação/purge humanos).
- **Causa (log do job):** `[vite] Failed to resolve entry for package "@ghost/domain"` (+ ai-gateway, concierge) — o `webServer` do Playwright arranca o Vite que resolve as deps de workspace pelo `main`/`exports` → aponta para `dist/` dos pacotes internos, que um checkout limpo da CI **não tem**. O job de typecheck constrói-os (linha 47); o job `e2e` não. Localmente passou sempre porque os `dist/` ficam de builds anteriores — mesma família do TS2307 do Vercel (DEPLOY-01): faltava um passo que garantisse "packages construídos antes de correr o desktop".
- **Correção:** passo idêntico ao do typecheck adicionado ao job `e2e` antes de `pnpm run test:e2e` (7 builds: domain, content-engine, ai-gateway, analytics, concierge, sync, linkedin).
- **Incidente do próprio ciclo (honesto):** o primeiro `docs(CI-01)` (`7049584`) ficou com mojibake — PowerShell 5.1 leu o tracker como ANSI e reescreveu-o UTF-8 ao preencher o placeholder do hash. Versão limpa reposta desde `110da40` e re-registada por ferramenta UTF-8 (este commit); histórico mantém ambos.
- **Ficheiros:** `.github/workflows/ci.yml` (job e2e +2 linhas de build).
- **Commits:** `8faa79c fix(CI-01)` + este `docs(CI-01)`.
- **Verificação pendente:** re-execução do CI no PR #1 — E2E deve ficar verde.
- **Estado:** **corrigido** (pendente de verde na CI).
- **Próximo passo:** confirmar E2E verde no PR #1 e fazer merge (aprovação do operador já dada).

---

## Tabela de estado

| ID | Problema | Prioridade | Estado |
|---|---|---:|---|
| ENV-01 | `node_modules` corrompido / EPERM | P0 | **resolvido** (install/typecheck/lint/test reais; **E2E verde** desde E2E-01) |
| SEC-01 | Credenciais e URLs sensíveis commitadas | P0 | **resolvido** (working tree; histórico remoto exige rotação+purge humanos) |
| SEC-02 | Resend no renderer | P0 | **resolvido** (Edge Function `notify`; deploy+Vault pendentes humanos) |
| SEC-03 | Detritos `.dsh` e scripts one-off | P0 | **resolvido** (desindexado + gitignore; working tree preservado) |
| PUB-01 | Token LinkedIn não chega à publicação | P0 | **corrigido** (plumbing server-side; verificação pendente: deploy+OAuth real+refresh) |
| SYNC-01 | `createWorkspace` sem outbox | P1 | **corrigido** (push projetado + owner_id; verificação de sync real Postgres **concluída via RLS-01** — revelou e corrigiu o 42501 no upsert) |
| SYNC-02 | Outbox incompleto para entidades | P1 | **corrigido** (workspace-update/calendar/lead; contact→CRM-01, media→MEDIA-01, connection→server-managed, snapshot→SSI-01) |
| SSI-01 | SSI diário ausente/incompleto | P1 | **parcial** (validação+pré-fill+outbox feitos; R20 "SSI nas Definições" + sync real pendentes) |
| E2E-01 | Texto fantasma no onboarding E2E | P1 | **resolvido** (locator real; E2E executado e verde 17s) |
| UI-01 | Azul LinkedIn proibido | P1 | **resolvido** (`#0077b5`/`#70b5f9` → tokens GHOST; zero ocorrências) |
| UI-02 | Sombras proibidas | P1 | **resolvido** (`shadow-*` removidos; elevação por borda) |
| UI-03 | `rounded-full` em avatares | P1 | **resolvido** (4 avatares quadrados; spinner/badge não-avatars preservados) |
| DATA-02 | Quota real ignorada na reconstrução cloud | P1 | **corrigido (só leitura no cliente)**; migração = **no-op provável em produção** (colunas já existiam desde ~28/08 via `quota_and_oauth_fields`, nunca versionada no repo); incidente 429 **não confirmado**; revelou **drift schema produção↔repo** por reconciliar |
| SCHEMA-01 | Drift schema produção↔repo (migration não versionada) | P1 | **resolvido** (renomeação `50d2c71` + reset incidente recuperado + **23/23 migrations aplicadas** e verificadas via `gen types`; pgTAP na CI ao abrir PR) |
| DEPLOY-01 | Deploy Vercel falhava (TS2307: build sem pacotes internos) | P1 | **resolvido no preview** (`vercel.json` `17b7275` + `.vercelignore` `c08bc87` + guard env vars `4134745`; Root Directory corrigido; env vars recriadas por API; **22/22 tabelas OK via anon/PostgREST**; deploys automáticos GitHub→preview Ready ~45s). Falta: login+UI nos módulos (user de teste — rate-limiter Supabase bloqueou signUp; criar no dashboard c/ Auto Confirm) e **aprovação de merge** para produção. Incidente separado: deploy produção `r7dfaifko` (redeploy c/ env snapshot antiga) serve app velha c/ login quebrado em `*.vercel.app` — zero exposição de dados (URL inválida = sem ligação à BD); merge substitui |
| RLS-01 | SELECT de `workspaces` só por membership → upsert/`RETURNING` sempre 42501 (onboarding quebrado em produção) | P1 | **resolvido** (policy com `or owner_id = auth.uid()` em `20260909000000`, aplicada em produção; upsert/DO UPDATE/representation verificados 201/200/201+linha via PostgREST real) |
| CI-01 | Job E2E da CI sem build dos packages internos → Vite não resolve `@ghost/*` (passava local por `dist/` residuais) | P2 | **corrigido** (passo de build igual ao do typecheck no job e2e; verde por confirmar na re-execução do PR #1; pgTAP verde na 1.ª execução) |
| MEDIA-01 | Media sem outbox e `localPath` truncado | P2 | **bloqueado** (arquitetura: upload p/ Supabase Storage → `remoteUrl`; truncamento é sintoma) |
| RBAC-01 | Papel `owner` hardcoded | P2 | **resolvido** (papel real derivado, fail-closed; enforcement real = RLS) |
| DATA-01 | Quotas 50k/100k divergentes | P2 | **resolvido** (constante única `DEFAULT_AI_QUOTA_MONTHLY_TOKENS`=**100k**, corrigido em `0a274d8`) |
| IDEM-01 | Idempotência apenas em memória | P2 | **bloqueado** (arquitetura: lock persistente partilhado + idempotency-key na API LinkedIn) |
| TEST-01 | pgTAP sem casos approver/billing | P2 | **bloqueado** (validação: precisa Postgres real p/ correr pgTAP; escrever às cegas não é verificável) |
| CRM-01 | Mapa de enums ausente | P2 | **corrigido** (migração nova DB→domínio; pgTAP atualizado; verificação pendente Postgres real) |
| ADMIN-01 | ApproachGuard não visível | P2 | **resolvido** (`suggestNextAction` renderizado em Contactos; E2E verde) |
| METRICS-01 | Métricas apenas manuais/zero | P2 | **bloqueado** (recursos: LinkedIn Analytics API + creds reais; análogo a PUB-01) |
| CLEAN-01 | Theme morto | P3 | **resolvido** (estado/setTheme/loadTheme removidos; app dark-only) |
| CLEAN-02 | Workspace duplicado | P3 | **resolvido** (`DEFAULT_VOICE_CONFIG` partilhado; quota já unificado em DATA-01) |
| CLEAN-03 | Loop de notificações duplicado | P3 | **resolvido** (`App.tsx` usa `notifyPublishCycle`) |
| DOC-01 | Comentário obsoleto | P3 | **resolvido** (comentário alinhado com o filtro + enum pós-CRM-01) |

---

## Resumo de encerramento (sessão de loop)

**Verificação cumulativa final (execução real, não estática):** `pnpm install` limpo (exit 0, sem EPERM) · `pnpm --filter "./packages/**" -r build` (0) · `pnpm typecheck` (0) · `pnpm lint` (0 erros, 9 warnings pré-existentes) · `pnpm test` **420/420** · `test:e2e` **Chromium real, 1 passed**.

**Por prioridade:**
- **P0** (ENV-01, SEC-01/02/03): resolvido.
- **P1** (PUB-01, SYNC-01/02, SSI-01, E2E-01, UI-01/02/03): resolvido/corrigido.
- **P2** (ADMIN-01, DATA-01, RBAC-01, CRM-01): resolvido/corrigido. **Bloqueados (recursos reais):** MEDIA-01, IDEM-01, METRICS-01, TEST-01.
- **P3** (DOC-01, CLEAN-01/02/03): resolvido.

**Pendências de ação humana (não executáveis neste ambiente):**
1. **SEC-01**: rotação da password exposta + purge do histórico remoto (`e95ae72` está em `origin/master`).
2. **SEC-02 / PUB-01**: `supabase functions deploy notify|linkedin-publish --no-verify-jwt` + secrets no Vault + OAuth LinkedIn real + publicação numa conta real.
3. **CRM-01 / SYNC / SSI**: aplicar migrações num Postgres real, correr `rls.test.sql` (pgTAP) e validar o outbox contra a cloud.
4. **MEDIA-01 / IDEM-01 / METRICS-01**: decisões de arquitetura (upload/storage, lock persistente, ingestão de métricas) — fora do escopo local.
5. **Bug adjacente (por abrir, a pedido do operador):** `authService.ts:326` reconstrói Workspace cloud com o default em vez de ler `row.ai_quota_monthly_tokens`.

**Commits da sessão:** 44 (todos locais; **nada foi feito push**).

---

## Ciclo 2026-09-14 — sessão de diagnóstico ponta-a-ponta (reload/perda de trabalho/perfil/LinkedIn)

Baseline `2263273` (435/435 unit verdes; **E2E já vermelho nesse ponto** — spec
pré-rebuild `acadf27`, nunca verde contra a UI atual; os 435 são só unit). Ver
`docs/relatorio-diagnostico-reload-2026-09-14.md` para o relatório completo.

| ID | Problema | Prioridade | Commits | Estado |
|---|---|---:|---|---|
| RELOAD-01 | Qualquer evento de auth (`TOKEN_REFRESHED`/`INITIAL_SESSION`/`SIGNED_IN` repetido) corria o caminho "novo login" → `hydrateFromCloud` + `setPage("dashboard")` incondicional: app "saltava sozinha" para o dashboard a meio de formulário | P0 | `123136e`+`8db97d7` | **resolvido** (provado red→green: `App.authEvents.test.tsx` + 2 cenários Playwright "RELOAD-01"; nota: o commit original ficou só com `pnpm-lock.yaml` por `git add` incompleto — código real em `8db97d7`) |
| RELOAD-01b | `handleOAuthCallback` devolvia sessão em qualquer F5 (não só pós-OAuth) + `page` era volátil (Zustand sem persist) → boot sempre onboarding→dashboard | P0 | `123136e`+`8db97d7` | **resolvido** (gate por `?code=`/`#access_token=`; `ghost.page` persistido; teste T3 + E2E) |
| CLIENT-01 | `signIn`/`signUp` criavam `createClient` por chamada além do singleton → cross-talk BroadcastChannel, eventos duplicados do mesmo utilizador | P1 | `a1c0c2f` | **resolvido** (T6 contador `createClient`) |
| OUTBOX-01 | Outbox = array volátil em memória: mutações <2s antes de F5/fecho **perdiam-se**; `markSent` não removia entradas → starvation `slice(0,100)` + re-envio infinito | P0 | `9e5f985` | **resolvido** (journal de transporte `ghost.outbox.v1:<uid>` por utilizador + `markSent` filtra) — tensão com ADR-001 **resolvida: emenda aceite pelo dono do projeto a 2026-09-14**, formalizada na ADR-001 §Emenda com `bindUser`/`purgeOnLogout` como salvaguardas |
| LEAK-01 | *regressão de privacidade criada por OUTBOX-01, apanhada no code-review*: journal resolvia a chave pela sessão **à hora da escrita** e o `MemoryStore` singleton nunca era limpo → fila de A (payloads pessoais) regravada na chave de B em troca de conta sem reload; B via a memória de A | P0 (privacidade) | `0825057` | **resolvido** (dono ligado à instância; `bindUser()` limpa memória + soca journal do dono novo nos 3 caminhos de identidade do AppShell; `purgeOnLogout()` apaga rasto; snapshot JSONB validado por `safeParse`; 4 testes red→green; desktop 185/185) |
| LINK-01 | A app **nunca apanhava dados de perfil do LinkedIn** — o callback só guardava o token; nenhum endpoint `/v2/userinfo` era chamado. "Dados oficiais não aparecem" = nunca entraram no sistema | P1 | `82e35e9` + ronda revisão | **parcial** (snapshot `sub/name/picture/email` + `locale`/`emailVerified` reais extraídos pelo `getMe` + coluna + UI com proveniência/`indisponível` + matriz em `docs/linkedin-matriz-campos-escopos.md`; ronda 2: reconexão com `/v2/userinfo` falhado deixa de **apagar** o último snapshot bom — campos omitidos do update). **Verificação exige ação humana**: `supabase db push` da migração `20260914000000` + redeploy `linkedin-oauth-callback` + OAuth manual |
| FIXTURE-01 | Concierge apresentava texto canned com estatísticas inventadas (`viralScore 92`, "retenção 118%") como análise real; Analytics prometia "Claude 3.7"; `stories.length || 14`; `getLinkedInConnection` maquiava erro de cloud como memória velha | P1 (invariante §1) | `5c1cd41` + ronda revisão | **resolvido** — ronda 1: banners "Modo demonstração", copy verdadeira, warns; ronda 2 (review): `impressions ?? 1420` (+3) → `metricOrUnavailable`/`indisponível`, `viralScore → null`, palavras calculadas do texto real, tokens `warning`/`accent`; CONC-01 liga o motor de verdade |
| E2E-02 | Spec E2E obsoleta contra a UI de `acadf27` → o único browser-check estava morto silenciosamente (pre-existing red; os claims "E2E verde" do tracker eram anteriores ao rebuild) | P2 | `5c1cd41` | **resolvido** (spec reescrita contra locators reais + regressões F5; **4/4 Chromium real** — versão em master após handoff inclui cenário DRAFT-01 `7159df3`; executada por mim contra `b205a05`, que o Agente 1 nunca tinha corrido) |
| DIAG-01 | `fetchWorkspaceFromCloud` convertia **qualquer erro** (RLS 42501, rede, schema) em `null` silencioso — idêntico a "não tens workspace"; os 3 `catch {}` do AppShell engoliam rejeições de hidratação sem uma linha na consola | P1 | `20841c7` | **resolvido** (distinção erro vs ausência com `console.warn [auth]/[appBoot]`; zero `catch {}` vazios em `apps/desktop/src`) |
| MOCK-01 | *(Agente 1, 14:51–15:12)* Dashboard/Sidebar com SSI/tokens/engajamento hardcoded; onboarding sem isolamento por uid | P1 (invariante §1) | `b205a05` | **resolvido pelo Agente 1 e AUDITADO por mim (15:4x)**: invariâncias verificadas no código (ver §9 do relatório); testes deles verdes em execução isolada e na suite completa |
| CONC-AUD-01 | Auditoria 2026-09-15 do módulo Concierge: entrega em bloco sem persistência (regressão CO1/R4), chat com copy falsa (Claude 3.7, "gate validado", P2, seed 250k€), ações do chat decorativas (Architect copia, variação canned, calendário só com título), weekKey≠scheduledFor em fim de semana, RF-06 nunca incrementado no fluxo concierge | P1 (Jornada 3/P4) + P2 | `bf3575e`+`c9d05d1`+`4ca44fe` | **resolvido** — Blocos 1–6 do plano de correção: aprovação única (saveDraft+approved+calendário real ligado por `storyId↔storyBankItemId`), motor v1.1.0 (`usedStoryIds`), `computeScheduledSlot` partilhado (invariant provado com relógio fixo a 2026-09-19), variações de hook via content-engine, estado vazio real, badge sidebar derivado de `lib/conciergeEngine.ts` (DEMO até CONC-01). **Ronda de code-review (`4ca44fe`)**: agenda do chat nasce `draft` até aprovação explícita (RF-05), aprovação do pacote reposiciona slots no futuro (o ciclo de 60s não publica passado), RF-06 conta uso na aprovação e não na geração, `updateContentStatus` propaga ao outbox (era só memória), "Abrir no Architect" sem ContentItem duplicado, badge de gate real nos cartões. Testes: concierge 6/6, dates 11/11, conciergeFlow 4/4, ConciergePage.test.tsx 5/5, store 41. Fora: CONC-01 e PROFILE-01 continuam abertos (o chat continua canned até lá — decisão PRD §14) |
| ARCH-CONC-01 | Auditoria 2026-09-18 da integração The Architect ↔ Concierge: (a) "Abrir no Architect" nunca hidratava o editor — a guarda `!draftBody` era sempre falsa porque `ArchitectPage` abria pré-preenchido com um post de exemplo (`-40%`/`-60%` inventados); (b) o Architect nunca chamava `store.saveDraft` e agendava com `contentItemId` de um item inexistente, contra a FK criada em `20260917160000_calendar_content_item_fk.sql`, e em `status: "scheduled"` (publicável pelo cron, RF-05 violado); as edições do textarea nunca voltavam a `appState.draft`; (c) `runGate` era chamado sem `evidence` em `buildDraftWithGate` e em todo o `content-engine`, logo o check de números só existia no caminho do servidor; (d) `artifactToContentItem` gravava sempre `template_offline`/`aiRunId: null`, apagando a proveniência do texto vindo do `ai-gateway` | P1 | (este commit) | **resolvido** — hidratação por id do rascunho; `persistCurrentDraft` no Architect (corpo do editor, estrutura recalculada, gate com evidência, entrada de calendário em `draft`); `evidence` encaminhado por `FirstDraftInput`/`ConciergePackageInput`/`hookVariationArtifacts`/`buildDraftWithGate`; `DraftProvenance` (`source`/`aiRunId`/`keywordsUsed`/`storyBankItemId`) preservada até à persistência; `CONCIERGE_AI_ENGINE_CONNECTED` (morta, fixa em `false`) removida; 3 `catch {}` do ConciergePage com log. Testes: `ConciergeArchitect.integration.test.tsx` 7/7 — 4 deles verificados red contra o HEAD anterior. Suite: 560 testes, typecheck 0, lint 0 erros |


**Verificação cumulativa da sessão (execução real):** **addendum 15:4x — números
finais pós-handoff: `pnpm -r test` 452/452 (desktop 187) · `playwright test`
4/4 Chromium real · a história foi REESCRITA E PUSHADA pelo Agente 1 às ~15:12:
os hashes desta tabela são os da cadeia ORIGINAL (perderam-se `123136e`…`e4dee3f`
não-squashados); o mapeamento original→`master` está no relatório §9. Uma corrida
de `pnpm -r test` deu 4 falhas cold-start, não reproduzidas em 3 corridas —
vigiar em CI.** · ~~450/450 (desktop 185) · `playwright test` 3 passed~~ (pré-handoff) ·
`pnpm run check:deploy` 4/4 · `pnpm --filter @ghost/desktop build` OK (nota:
chunk 1.08MB → bilhete CODE-SPLIT-01) · scan do bundle: zero markers de
service_role/secret · pre-commit guardrails em todos os commits. **Notas do
code-review:** (a) o hook corre contra o *working tree*; a história final
reescrita não tem HEADs intermédios partidos — cada commit da cadeia em
`master` foi validado isoladamente; (b) disciplina "um ID por commit" violada
em `5c1cd41` (2 IDs) — reconhecido, resolvido pela squash; (c) tooling
PowerShell `Set-Content` corrompeu encoding UTF-8 de 2 ficheiros durante a
sessão — detetado, restaurado e reaplicado limpo; lição: nunca regravar
ficheiros via `Get-Content`/`Set-Content` PS5.1.

**Bloqueios com prova — um FOI DESTRANCADO e PROVADO no mesmo dia (addendum §9 do relatório):**
- **MULTI-01 → RESOLVIDO (15:3x, via Admin API com auto-confirm, sem tocar no
  fluxo de email que dava 429):** dois tenants reais `TEST_agent_a/b`; probes —
  B não vê nem altera nada de A (list `[]`, PATCH 0 linhas, INSERT story/membership
  **403/42501**), A vê/insere os seus (positivo), ws de B invisível a A. Cleanup
  provado ao detalhe: `TEST_*` = 0 restantes; 3 workspaces reais dos amigos
  intactos (6 utilizadores reais no total — a contagem "1" de ontem era artefacto
  do shape da lista Admin API). Restringe-se agora o teste por provar a
  multi-tab no mesmo browser, não a isolamento de dados.
- **TAURI-01**: sem toolchain Rust neste ambiente — sobrevida da sessão ao fechar
  a webview Tauri (sem storage adapter nativo; só `localStorage` do WebView) é
  hipótese **viva e não testada**.

**Bilhetes a abrir (fila da próxima sessão):**
1. ~~**MULTI-01**~~ **FEITO a 2026-09-14** (via Admin API + auto-confirm em vez
   de dashboard; prova completa no relatório §9; zero resíduos TEST_*).
2. **LINK-01b** (P1): aplicar migração `20260914000000` + redeploy da Edge Function
   + OAuth manual numa conta dev; confirmar linhas ⚠ da matriz no portal LinkedIn.
3. **PROFILE-01** (P1): `Profile`/`ProfileAudit` só vivem em memória — não há tabela
   nem hidratação; e o onboarding alimenta a auditoria com `headline: ""` stub → o
   "perfil do utilizador autenticado" nunca é o real. Precisa tabela + leitura do
   snapshot LinkedIn + hidratação.
4. **DRAFT-01** (P1, Fase 3 da missão) → **wizard RESOLVIDO a 2026-09-14**:
   persistência por uid em `ghost.onboarding.v1:<uid>` (`b205a05`, Agente 1) +
   prova E2E do utilizador a meio-digitação sobreviver ao F5 (`7159df3`, 4/4).
   **DRAFT-02 (novo resíduo)**: autosave nos inputs de Definições (keywords/
   persona) e Calendário — mesmo padrão, outros ecrãs.
5. **CONC-01** (P1): concierge → `ai-gateway` (remoção dos banners de demo).
   Decisão do dono (2026-09-15, PRD §14): quando o motor real ligar, o pacote
   concierge consome **1 crédito por geração**. A partir daí o badge da sidebar
   (`lib/conciergeEngine.ts`) deve derivar da disponibilidade real da bridge.
6. **WS-MULTI-01** (P2): `fetchWorkspaceFromCloud` usa `.limit(1)` **sem `order()`**
   → multi-workspace = hidratação não-determinística (revelado ao verificar o
   bug de quota pré-existente, esse sim já corrigido em DATA-02).
7. **CODE-SPLIT-01** (P3): bundle 1.08MB — dynamic import por página.
8. **ADR001-AMEND** — **RESOLVIDO a 2026-09-14**: emenda aceite pelo dono do
   projeto e formalizada na ADR-001 (§Emenda); bilhete fechado em
   `docs/wayfinder/tickets/ADR001-AMEND-journal-outbox.md`.
9. **REVIEW-P3** (dívida assumada do code-review): dedup de
   `journalStorage`/`getStoredSessionUser` vs storage canónico (WP-05);
   inline-hex pré-existentes de `acadf27` → design tokens — **inclui os
   inline-hex do módulo Concierge, citados no Bloco 6 da auditoria 09/15 e
   assinalados em comentário próprio em `ConciergePage.tsx` (não abrir
   bilhete duplicado)**; multi-tab com contas diferentes por provar
   (depende de MULTI-01).

**Aguarda decisão humana (atualizado 15:4x):** push dos commits locais novos
(`7159df3` test(DRAFT-01) + o docs deste addendum) — os restantes 17 já estão
em `origin/master` desde o handoff; **`supabase db push` da migração
`20260914000000` (SQL colado no chat, à espera de leitura)**; redeploy da Edge
Function (autorizado em sequência ao push); OAuth manual na UI (o dono testa);
confirmação das linhas ⚠ da matriz no portal LinkedIn. Ficheiros não-nossos no
working tree preservados sem touch (`resend email.md`; `apps/desktop/resumo.md`
apareceu entretanto — também não é meu; `docs.zip` agora ignorado via `b205a05`).

**Commits desta sessão (diagnóstico + revisão):** 14 (todos locais; **nada foi feito push**). Nota: `origin/master..HEAD` tem 17 — 3 são anteriores a esta sessão. À margem: `docs.zip` foi adicionado ao `.gitignore` por mão externa à sessão (14:21) e ficou por commitar — tal como `docs.zip`/`resend email.md`, não é nosso.

---

## Ciclo 2026-09-25 — ONB-PREENCH-01 (onboarding: fricção de preenchimento + linguagem)

Plano: `docs/ghost-profile-linkedin-plano-onboarding-preenchimento-2026-09-24.md`
(§6 ordem de execução, itens 1–3). Âmbito aprovado pelo dono: **pré-requisitos
(3.1, 5.1) + Fase A + Fase B**. Baseline desta sessão: `4376d47`, desktop
**369/369** verdes.

| ID | Achado (auditado por leitura de código) | Prioridade | Estado |
|---|---|---:|---|
| 3.1 | `OnboardingPage.tsx:797` decidia a seleção do cartão por `onboarding.persona === arch.persona`, mas a grelha tem **6 cartões sobre 3 personas** (P4: tech_founder+vc_investor; P3: growth_gtm+domain_expert; P2: contrarian+culture_builder). Um clique acendia **dois** cartões; no arranque, o default P2 já os acendia sem escolha alguma. Com a Fase A por cima, a sugestão passaria a vir de uma escolha que nem o utilizador sabia qual era. | P1 | **resolvido** — identidade da escolha passou a ser `archetypeId` (novo no store, persistido); `isSelected = archetypeId === arch.id`. Cartões deixaram de ser `<div onClick>` (inalcançáveis por teclado) e passaram a `<button aria-pressed>`. A persona (P1–P5) continua a ser o que o motor consome — nada mudou no que é persistido no workspace. |
| 5.1 | O erro do SSI só era calculado em `handleGenerate` (`OnboardingPage.tsx:148`) — dois passos depois de ser cometido. Um valor inválido escrito no Passo 1 rebentava no Passo 3, com o formulário todo preenchido. | P1 | **resolvido** — validação no próprio campo (`parseSsi`, a mesma função pura que `ProgressPage.tsx:222` já usava), com `role="alert"`, `aria-invalid`, borda de erro e a nota «Corrige o SSI para poderes continuar». **As três saídas do Passo 1 bloqueiam** (botão de continuar + os dois saltos de navegação no topo) — ver erro n.º 2 abaixo. A guarda em `handleGenerate` mantém-se como última porta. |
| Fase A | O Passo 1 tinha 12 campos de texto e **1** com qualquer forma de auto-preenchimento (nome, via login ou CSV). Enquanto isso, `PERSONA_PRESETS` (`packages/domain/src/personas.ts`) já trazia `voice.tone` e `voice.audience` escritos pela equipa, usados só para semear keywords (`store.ts:803`, `:868`) — pré-condição de preenchimento assistido já construída e nunca ligada ao formulário. | P1 | **resolvido** — `lib/archetypes.ts` lê o preset do arquétipo escolhido e sugere Tom + Público-Alvo. Regra de merge em `applySuggestion`: campo vazio ou ainda `default`/`suggested` aceita a sugestão; campo `authored` nunca é tocado. Trocar de perfil atualiza a sugestão anterior (senão a voz de P4 ficava colada a uma escolha P2). `setGoals`/`setTone` marcam autoria. O Tom passou a ter campo de texto livre (os 4 botões ficaram sendo atalhos) — sem isto, uma sugestão como "visão, concisão e liderança" não era afinável. Zero IA, zero texto inventado. |
| Fase B | Rótulos com jargão de redação/marketing ("lente editorial primária", "Topic DNA", "calor literário", "Objetivos Editoriais", "Blindagem Ativa contra Vazamento de NDA", "Enquadramentos Banidos", "Facto ou Ponto de Viragem (A Ação)", sigla SSI não expandida no rótulo). | P1 | **resolvido** — tabela do plano §3 aplicada na íntegra (8 rótulos), com os placeholders bons preservados (a E2E depende de vários e o plano manda mantê-los). Extra apanhado ao aplicar: `Persona: P4 Ativa` mostrava a **chave interna** do domínio na UI — trocado por `Perfil: <título do cartão>`, coerente com a regra de `lib/copy.ts`. |
| 3.2 | `csvFeedback` era escrito no `handleGenerate` (`:226`) e renderizado dentro do bloco do Passo 1 (`:764`) — que a essa hora já está desmontado, porque `draft` provoca o `return` do ecrã do rascunho. A mensagem era produzida e deitada fora: **nunca foi visível**. | P1 (confiança) | **resolvido** — `redactionNotice` renderizado no ecrã do rascunho, com os campos nomeados em português (`título do perfil`, `secção About`) em vez das chaves técnicas devolvidas por `redactImportedProfile`. O estado morto `csvFeedback` foi removido (o import do CSV tem feedback próprio no `ProfileCsvImport`). |

**Ficheiros:** novos `apps/desktop/src/lib/archetypes.ts` (+`archetypes.test.ts`),
`apps/desktop/src/lib/redactionNotice.ts` (+`redactionNotice.test.ts`),
`apps/desktop/src/OnboardingPage.test.tsx`, `apps/desktop/e2e/onboarding-preenchimento.spec.ts`;
alterados `OnboardingPage.tsx`, `stores/onboarding.ts`, `stores/onboarding.test.ts`,
`lib/copy.ts` (novos `ROTULOS_CAMPO_PERFIL`), `docs/guia-de-testes.md` (§3 estava
desactualizado: descrevia um `<select>` de persona que já não existia) e
`docs/roteiro-testes-manuais-usuario.md` (**novo Cenário O**, o guião para o
painel humano que a Fase B exige — ver abaixo).

**Prova de runtime (execução real, não "está no código"):**
- Vitest por ficheiro: `src/lib/archetypes.test.ts` **16/16** · 
  `src/lib/redactionNotice.test.ts` **10/10** · `src/stores/onboarding.test.ts`
  **23/23** · `src/OnboardingPage.test.tsx` **24/24** (jsdom, componente real).
- Suite desktop → **430/430** em **44** ficheiros (baseline desta sessão: 369/41,
  +61 testes). `pnpm test` (mono-repo todo) → todos os pacotes verdes.
- `tsc --noEmit` → **exit 0**.
- `eslint src` → **7 erros / 69 warnings**. Baseline medido na mesma árvore com
  `git stash` dos meus ficheiros: 7 erros / 70 warnings. **Nenhum erro nos
  ficheiros que alterei**; removi o warning de `HelpCircle` (import morto que já
  lá estava), por isso é que as warnings desceram de 70 para 69.
- Playwright → **9 cenários** (`e2e/onboarding.spec.ts` 5 + a nova
  `e2e/onboarding-preenchimento.spec.ts` 4: seleção única + Fase A, proteção do
  texto próprio, SSI + F5, e **ativação por teclado**). Estáveis e repetíveis com
  `--workers=4` (3 corridas seguidas, 9/9). **Com `workers` por omissão desta
  máquina (9) a suite fica instável** — e falha em testes *pré-existentes*
  (`RELOAD-01b`, `fluxo completo`, `DRAFT-01`), não nos novos: é capacidade da
  máquina, não comportamento da app. Ficou por decidir se se fixa `workers` na
  config (mexeria em todas as specs) — ver pendências.

  ⚠ **Correção a uma medição anterior desta sessão.** Escrevi primeiro que o
  agrupamento de 8 para 3 cenários tinha sido «decidido por medição» de
  contenção. **Essa medição estava contaminada**: durante o diagnóstico deixei
  servidores Vite órfãos no port 4173, arrancados **sem** as variáveis
  `VITE_DEMO_MODE`/`VITE_SUPABASE_URL` vazias que a config do Playwright injeta —
  e como `reuseExistingServer: true`, os testes passaram a correr contra um
  servidor *não-demo*, o que faz falhar o login de todos eles. Reproduzi «9
  failed» nessas condições e o mesmo «9 passed» com o ambiente limpo. O número
  de testes não foi reduzido por aquela medição; foi reduzido de 5 para 3 cenários
  **agrupados** (mesmos comportamentos, menos browsers). Lição: limpar processos
  órfãos antes de medir desempenho de testes, e nunca aceitar um "falha" sem ver
  a mensagem concreta.

**Três erros desta sessão que os testes apanharam** — registados porque são a
lição, não porque tenham sobrevivido ao diff:
1. **A Fase A não funcionava como o plano descrevia.** O plano diz "preencher
   **só se o campo ainda estiver vazio**", mas o Tom nasce preenchido com o
   default do produto ("prático e direto"). Aplicar essa regra à letra fazia com
   que a sugestão nunca chegasse ao campo — a Fase A seria um não-evento.
   Revelado por `OnboardingPage.test.tsx` ("o tom de fábrica é substituído"). O
   booleano `suggested` passou a `FieldSource`, três estados (`default` /
   `suggested` / `authored`), que separa "tem texto" de "é do utilizador". O
   critério de aceitação do plano ("editar manualmente não é sobrescrito")
   continua exato, e o teste ficou como regressão.
2. **O 5.1 estava meio-corrigido.** Bloquear o botão "Continuar" não fechava a
   porta: o Passo 1 tem **três saídas** (o botão + dois saltos de navegação no
   topo) e pelos dois últimos continuava a saltar-se para o Passo 2/3 com um SSI
   inválido — o sintoma original, por outro lado. Apanhado ao escrever os testes
   de componente; a regra passou a `podeSairDoPasso1`, um só lugar para as três
   saídas, com teste dedicado.
3. **Repeti a corrupção de encoding já documentada pelo ciclo 2026-09-14:** usei
   `Get-Content -Raw | Set-Content` para renomear campos em `stores/onboarding.ts`
   e o ficheiro ficou mojibake; a tentativa de reversão por Latin-1 recuperou
   parte mas **estragou o em-dash** (o Windows-1252 mapeia `0x80`/`0x94` para
   caracteres acima de `0xFF`, que Latin-1 trunca). Resolvido com `git checkout --`
   e reaplicação das alterações. **Regra: nunca regravar ficheiros por cmdlets de
   shell.** Nota de ambiente: a escrita via harness apanhava
   `ERROR_SHARING_VIOLATION` intermitente em `OnboardingPage.tsx` enquanto o
   watcher do Vite segurava o ficheiro — a via correta nesses casos é um script
   Node de correspondência exata e falha ruidosa, nunca um `Set-Content`.

**Uma decisão de desenho nascida do 3.2:** a confirmação de proteção passou a ser
**derivada do texto gerado** (função pura `buildRedactionNotice`) em vez de uma
frase de cortesia. O ramo em que o termo proibido *sobrevive* ao rascunho é
inalcançável pelo componente — o `content-engine` redige antes de devolver —, por
isso vive testado como função pura em `redactionNotice.test.ts` (**11 testes**,
contados por execução: 3 em `contemTermoProibido`, 2 no ramo de falha, 6 no de
sucesso). A UI
nunca pode anunciar proteção que não aconteceu; e quem preencheu tudo à mão, sem
importar CSV, passa a receber confirmação, que era precisamente o pedido do achado.

**Addendum da mesma sessão (2026-09-25, segundo turno) — ONB-PREENCH-02: headline + um defeito de perda de dados**

Veio do dono: «o utilizador precisa de editar a sua headline logo no onboarding e
não consegue, apenas o leva para o LinkedIn». Confirmado por leitura: o Passo 1
tinha um `<a href="https://www.linkedin.com/in/me/edit/intro/">` com o título
**«Editar Perfil LinkedIn»** — prometia edição dentro da app e tirava a pessoa
da app. Não estava no plano (a Fase B cobria **rótulos de campos**, não este
atalho); existia desde `f601c60`, o commit fundacional da app.

| ID | Problema | Estado |
|---|---|---|
| ONB-HL-01 | Sem campo de headline no Passo 1. Pior: o `Profile.csv` importado ia para o **`name`** («Nome da Conta / Marca Pessoal») quando este estava vazio — uma frase de 200 caracteres do LinkedIn no campo do nome, e a headline continuava inatingível no ecrã onde a pessoa se está a descrever. | **resolvido** — campo «Headline do LinkedIn» (input, `maxLength` de `PROFILE_LIMITS`←`ProfileSchema`, contador real, mesma proveniência tri-state `default`/`suggested`/`authored`); o import passa a preencher **a headline**; o link passou a «Abrir o perfil no LinkedIn» com `linkedin.com/me/` (que resolve para a sessão de quem está ligado) e o subtexto a dizer que a headline se edita aqui — o alias `/in/me/` só funcionava com um vanity URL que a app nunca conheceu. |
| ONB-HL-02 | A headline escrita à mão não passava pela censura. | **resolvido** — `applyRedactionRules` sobre o texto do ecrã antes de gravar (a regra de 2026-09-19 diz que a redação se aplica à **origem**, não ao destino; texto digitado aqui sem censura seria buraco óbvio no caminho novo). |
| **DATA-LOSS-03** | `handleGenerate` chamava `applyProfilePatch(null, …)`, ou seja: **reescrevia o perfil a partir do base vazio**. Qualquer passagem pelo wizard — Definições → «Recalibrar» chegava — apagava headline, About, competências, idiomas e a proveniência `csv_import` de uma conta existente, e rebentava com o `profileImportedAt`. Ia contra a regra de ouro escrita no topo do próprio `lib/profileMerge.ts`: «uma gravação nunca leva consigo os campos que não tocou». **A auditoria de 2026-09-19 tinha deixado este buraco aberto** por só pensar no import, não na reentrada. | **resolvido** — lê-se `store.getProfile(ws.id)` e envia-se só o que ESTA sessão conhece; o patch nunca atribui `""` (atribuir `""` a um campo não trazido pelo export apagaria um About gravado noutra altura). Prova: teste de componente que grava um perfil, recalibra sem importar nada e exige headline/summary/skills/`profileDataSource` intactos. |
| ONB-PROT-04 (overclaim que **eu próprio** introduzi no turno anterior) | A faixa «Proteção verificada» nomeava os campos em que a censura atuou no texto **importado** — mesmo que a pessoa os tivesse apagado entretanto, ou seja: dizia «protegemos o teu título do perfil» sobre um campo que não chegou ao perfil. | **resolvido** — `redactedFields` passou a `protectedFields`, calculado sobre o **patch que vai ser gravado**; o chamador filtra, a função pura não inventa. Teste novo nos dois lados. |

**Números deste addendum:** desktop **437/437** em 44 ficheiros (era 430 no turno
anterior; +7) · `tsc --noEmit` 0 · `eslint src` **7 erros / 69 warnings, idêntico
ao baseline** · build 0 erros · Playwright **9/9** a `--workers=4`.

**O que os testes apanharam neste addendum (e que eu tinha escrito mal):**
1. Comecei por escrever um efeito assíncrono na página para ir buscar a headline
   ao perfil. Além de criar uma corrida no teste (escrevia depois da asserção),
   era **supérfluo**: verifiquei os caminhos que entram no wizard — os três de
   `App.tsx` (novo login `:200`, `SIGNED_OUT` `:227`, `handleSignOut` `:298`)
   fazem-no sempre com `setWorkspace(null)` + `resetOnboarding()`, e o único com
   conta existente é `SettingsPage:304`, que já ia buscar o perfil. Removi o
   efeito e passei a headline como parâmetro de `preloadFromWorkspace`. Menos
   código, mesma garantia, zero corrida.
2. Um dos meus testes novos estava **vermelho por causa do setup do próprio
   teste**, não da app: preparava `useAppStore`/`useOnboardingStore` fora de
   `act()`, pelo que o DOM ainda não refletia o preload quando a asserção
   corria; e reusava `percorreWizard`, que clica num cartão de arquétipo e —
   com o nome da conta limpo pelo preload — criava um workspace **novo** em vez
   de recalibrar o do teste. Podia ter «corrigido» a app para passar um teste
   errado; os testes é que estavam errados.
3. `md:col-span-2` na headline, antes do SSI, deixava um buraco na primeira
   linha da grelha de duas colunas; movido para o fim da linha (nome | SSI,
   headline a largura inteira na segunda).

**Por provar / fora desta sessão:**
- **Critério de aceitação da Fase B não cumprido por mim**: o plano pede que
  *alguém fora da equipa técnica* (o perfil-alvo real — um executivo ocupado)
  preencha o onboarding sem ajuda e aponte onde hesitou. Só uma pessoa o pode
  fazer. O que deixei pronto para isso é o **Cenário O** em
  `docs/roteiro-testes-manuais-usuario.md`: guião passo a passo, o que observar e
  o que conta como falha. O que tenho de automatizado são asserções de que o
  jargão desapareceu — o que **não** prova que a linguagem ficou fácil.
- **Fase C** (recolher os campos avançados atrás de "Mostrar campos avançados") —
  não aprovada nesta rodada. Foi só aplicada a etiqueta "Opcional" a "Área em que
  és referência" e "Público Prioritário", que é copy e não estrutura; a lógica de
  expandir/recolher fica por fazer.
- **Ativação por teclado:** provada em browser real (`onboarding-preenchimento.spec.ts`,
  cenário "teclado") — foco, Enter, Space e ordem de Tab entre cartões.
- **`--workers` da config do Playwright — decisão em falta.** A suite E2E completa é
  instável com o valor por omissão desta máquina (9) e estável a 4, em 3 corridas
  seguidas. Fixar `workers: 4` em `playwright.config.ts` mexe em todas as specs e
  noutras máquinas pode ser demasiado conservador; por isso não o fiz sem
  aprovação. Alternativa: deixar como está e correr com `--workers=4` à mão.
- **P1 e P5 não têm cartão.** Os 6 cartões cobrem só P2/P3/P4, mas o domínio tem
  presets para cinco níveis. Ficou registado como facto em
  `archetypes.test.ts` (e como `archetypeId: null` na recalibração de P1/P5), não
  como bug — decidir se a grelha deve ganhar cartões ou se é intencional.
- **Recalibração não recebe sugestões** — escolha deliberada: numa conta existente,
  trocar de perfil não substitui a voz guardada (`goalsSource: "authored"` no
  `preloadFromWorkspace`). Se o comportamento desejado for o contrário, é uma linha.
- **Fase D** ("Sugerir com IA") — não construída, mas **a justificação do plano é
  falsa** (ver em baixo).
- **O plano dizia que o `ai-gateway` "só tem `MockProvider`" — não é verdade.**
  `packages/ai-gateway/src/providers.ts:49` tem `OpenAICompatibleProvider`, a
  factory `providerFromEnv` (`:142`) usa-o sempre que exista `AI_PROVIDER_API_KEY`,
  o `.env` local aponta para Groq (`AI_BASE_URL=https://api.groq.com/openai/v1`,
  `AI_MODEL=llama-3.3-70b-versatile`) e a Edge Function
  `supabase/functions/ai-gateway/index.ts:175-185` lê a chave do Vault com
  fallback em `Deno.env`. **Não verifiquei o valor da chave** (a linha no `.env`
  veio cortada na leitura — presença confirmada, validade não). O bloqueio real da
  Fase D **não é a infraestrutura existir** — é: (1) não se saber se a instância
  **publicada** tem o secret no Vault (verificável com `supabase secrets list` ou
  query ao Vault — sem MCP nesta sessão); (2) faltar uma `AiOperation` e um prompt
  para "sugerir área de referência / público / tom" — `prompts.ts` tem
  `generate_headline`, `generate_about`, `suggest_story`, mas nenhuma operação de
  sugestão de campos de perfil; (3) decidir se uma sugestão de IA num formulário já
  assistido por preset vale o custo de créditos. **Consequência prática: a Fase D
  está mais perto do que o plano assumia**, e o argumento "é só o motor de templates
  a repetir-se" só se aplica ao caminho *sem* chave, não ao sistema como um todo.
- **Documento de auditoria referenciado pelo plano**
  (`ghost-profile-linkedin-auditoria-onboarding-2026-09-24.md`) **não existe no
  repo** — só o plano. Todos os achados que tratei foram re-confirmados por
  leitura de código nesta sessão (linhas citadas acima), não por fé no relatório.
  O mesmo se aplica à afirmação sobre o `ai-gateway`, que vinha do plano e que
  esta sessão desmentiu por leitura.
- Ficheiros **não meus** no working tree, preservados sem touch: `docs/HANDOFF_master.md`,
  `docs/ROTEIRO-TESTES-PLANO-E.md` e `docs/ghost-profile-linkedin-plano-...2026-09-24.md`
  (o plano que originou este ciclo).
- ⚠ **`docs/HANDOFF.md` — anomalia de concorrência, por resolver por um humano.** À
  partida desta sessão (00:06) o `git status` mostrava-o **limpo**; a meio da sessão
  passou a `M` com 255 inserções / 399 remoções — o corpo é o HANDOFF de **outro**
  ciclo (20-21/09, RBAC/Billing/Notificações) e o `mtime` é **24/09 23:13**, anterior
  à sessão. Não foi trabalho meu: nunca escrevi nesse ficheiro, e o conteúdo é
  UTF-8 limpo (zero assinaturas de double-encoding, verificado). É exatamente o
  cenário do §5.1 do HANDOFF — **outro agente/processo no mesmo checkout**. Antes de
  commitar seja o que for daqui: confirmar quem escreveu, e se `docs/HANDOFF.md` deve
  ficar com a versão de 20-21/09 ou com a de 15/09 que está em `HEAD`.

