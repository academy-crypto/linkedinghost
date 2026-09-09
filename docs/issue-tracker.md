# Issue Tracker â€” Ghost Profile LinkedIn (resolution loop v2)

Rastreador operacional do loop de resoluÃ§Ã£o definido em
`docs/ghost-profile-linkedin-plr-agent-loop-v2.md`, contra o relatÃ³rio
`relatorio de problema.md`. Ponto de referÃªncia `2048ed0`; estado analisado `HEAD e95ae72`.

Regras-chave aplicadas: **um ID por commit**; nunca declarar testes aprovados sem
execuÃ§Ã£o real; segredos nunca no repositÃ³rio/renderer/bundle/docs; fronteira
server-side para LinkedIn/Resend; design system GHOST.

---

## Passo 0 â€” VerificaÃ§Ã£o de estado remoto (obrigatÃ³rio, antes do 1.Âº ciclo)

- **Comando:** `git fetch origin` (exit 0) â†’ `git log origin/master -1` vs `git log HEAD -1` â†’ `git merge-base --is-ancestor e95ae72 origin/master`.
- **HEAD:** `e95ae72 feat: migraÃ§Ã£o seletiva Aâ†’B + LinkedIn Auth com OAuth real`
- **origin/master:** `e95ae72` (idÃªntico) Â· `git rev-list --left-right --count origin/master...HEAD` = `0  0`.
- **Resultado:** **`e95ae72` JÃ ESTÃ PUBLICADO em `origin/master`** (remoto `https://github.com/academy-crypto/linkedinghost.git`).
- **ConsequÃªncia (Passo 0):** o remoto contÃ©m hoje o claim falso de publicaÃ§Ã£o LinkedIn e as **credenciais de teste expostas em commits publicados**. Ordem de trabalho alterada: **hotfix isolado de `SEC-01` primeiro**, antes da fila P0â†’P1â†’P2 normal.
- **ComunicaÃ§Ã£o ao operador:** o histÃ³rico remoto contÃ©m segredo exposto. Remover do working tree **nÃ£o** remove do histÃ³rico; **rotaÃ§Ã£o/revogaÃ§Ã£o Ã© obrigatÃ³ria** (governance.md:34 "RotaÃ§Ã£o imediata de qualquer chave exposta"). Purge de histÃ³rico (`git filter-repo`/BFG + force-push) Ã© operaÃ§Ã£o destrutiva e **requer aprovaÃ§Ã£o humana explÃ­cita** â€” nÃ£o executada por este agente.

---

## Registos de ciclo

### Ciclo 2026-09-05-1324 â€” ENV-01
- **Problema:** `node_modules` corrompido por locks Windows / EPERM no `pnpm install`, bloqueando toda a verificaÃ§Ã£o por execuÃ§Ã£o (typecheck/lint/testes).
- **Causa confirmada:** Ã  data do relatÃ³rio, o bloqueio era real. No estado atual, os locks jÃ¡ nÃ£o se reproduzem (o `node_modules` problemÃ¡tico foi movido para `_lixo_modulos/`), permitindo instalaÃ§Ã£o limpa.
- **Ficheiros alterados:** nenhum (diagnÃ³stico de ambiente).
- **AlteraÃ§Ã£o realizada:** execuÃ§Ã£o das verificaÃ§Ãµes reais.
- **Commit:** n/a (sem alteraÃ§Ã£o de cÃ³digo).
- **Testes adicionados/atualizados:** n/a.
- **Comandos executados:**
  - `pnpm install` â†’ **exit 0** (341 pacotes, 15.8s; "Done").
  - `pnpm --filter "./packages/**" -r build` â†’ **exit 0** (8 libs com `dist/*.d.ts`).
  - `pnpm typecheck` â†’ **exit 0** (9 pacotes, incl. desktop). *Nota: requer build prÃ©vio das deps do workspace â€” os pacotes resolvem-se via `dist/index.d.ts`.*
  - `pnpm lint` â†’ **exit 0** (0 erros, 9 warnings prÃ©-existentes de imports nÃ£o usados).
  - `pnpm test` â†’ **exit 0** â€” **408/408 testes passam** (domain 143, local-store 58, content-engine 21, ai-gateway 46, analytics 10, concierge 4, sync 7, linkedin 17, desktop 102).
- **Resultado:** o claim do commit "408 testes 100% pass" estÃ¡ **confirmado por execuÃ§Ã£o**. ENV-01 deixa de bloquear verificaÃ§Ã£o.
- **Re-verificaÃ§Ã£o (2026-09-05, apÃ³s P2):** `pnpm install` â†’ **"Already up to date", exit 0** (10 projetos, 383ms) â€” sem EPERM/locks; `node_modules\.bin` com 15 binÃ¡rios, `packages/domain/dist/index.d.ts` presente. `pnpm test` â†’ **420/420** por **execuÃ§Ã£o real do Vitest** (output por pacote com contagens e timings, nÃ£o estÃ¡tico). `test:e2e` â†’ **Chromium real, 1 passed (3.6s)**. A contagem subiu de 408â†’420 com os testes adicionados nos ciclos SEC/PUB/SYNC/SSI.
- **Riscos/regressÃµes avaliados:** nenhum cÃ³digo alterado.
- **Bloqueios:** execuÃ§Ã£o **E2E (Playwright)** ainda nÃ£o confirmada (browsers podem nÃ£o estar instalados) â€” tratada no ciclo `E2E-01`, nÃ£o bloqueia verificaÃ§Ã£o unit/typecheck/lint.
- **PrÃ³ximo passo:** hotfix `SEC-01` (obrigatÃ³rio por Passo 0).

---

### Ciclo 2026-09-05-1324 â€” SEC-01
- **Problema:** credenciais de teste (`Teste123!` + emails `teste.e2e@*`) e URL do projeto Supabase hardcoded em ficheiros commitados.
- **Causa confirmada:** `.dsh/check-signin.mjs:13`, `.dsh/probe-auth.mjs:25-26,33-34`, `.dsh/validate-login.mjs:17` e `docs/guia-de-testes.md:12-13,28-29,432` continham literalmente password, email de teste e URL `https://grpxjyubijnueirmoinp.supabase.co`. Confirmado por leitura direta antes de editar.
- **Ficheiros alterados:** `.dsh/check-signin.mjs`, `.dsh/probe-auth.mjs`, `.dsh/validate-login.mjs`, `docs/guia-de-testes.md`.
- **AlteraÃ§Ã£o realizada:** scripts passam a ler `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `TEST_EMAIL`, `TEST_PASSWORD` (e `TEST_EMAIL_ALT` opcional) do `.env`/`process.env` via helper `env()`, com guarda `MISSING_ENV` + `process.exit(2)`; nenhum literal de segredo permanece. Doc: valores literais substituÃ­dos por referÃªncias a `.env`.
- **Commit:** `bc88b87 fix(SEC-01): remover credenciais de teste e URLs hardcoded dos scripts .dsh e guia-de-testes` (sÃ³ este ID).
- **Testes adicionados/atualizados:** nenhum teste TS Ã© relevante (ficheiros fora do scope de typecheck/lint/vitest). VerificaÃ§Ã£o aplicÃ¡vel: `node --check` nos 3 scripts (exit 0) + secret-scan por grep.
- **Comandos executados:** `node --check` Ã—3; `grep Teste123|teste.e2e|grpxjyubijnueirmoinp`; `pnpm typecheck` (0), `pnpm lint` (0), `pnpm test` (0, 408/408).
- **Resultado:** `Teste123!`/`teste.e2e@` **ausentes de todos os ficheiros tracked**. OcorrÃªncias restantes de `grpxjyubijnueirmoinp` sÃ£o sÃ³ o `project_id` legÃ­timo em `supabase/config.toml` e referÃªncias de ambiente em `docs/governance.md`, `docs/handoff-login-onboarding-ssi.md`, `security-reports/*` â€” fora do scope declarado de SEC-01 (`.dsh/*.mjs` + `docs/guia-de-testes.md`) e nÃ£o-credencial (URL pÃºblico por design, vai no bundle).
- **Riscos/regressÃµes avaliados:** diff revisto â€” sÃ³ os 4 ficheiros, sem alteraÃ§Ãµes fora de scope, sem segredos novos, sem tocar design system. Suite verde apÃ³s alteraÃ§Ã£o.
- **Bloqueios / ESCALADA HUMANA (crÃ­tico):** o segredo **jÃ¡ estÃ¡ publicado no histÃ³rico de `origin/master`** (Passo 0). Remover do working tree **nÃ£o** o remove do histÃ³rico. AÃ§Ãµes que **exigem aprovaÃ§Ã£o humana explÃ­cita** e **nÃ£o** foram executadas: (1) **rotaÃ§Ã£o/revogaÃ§Ã£o** da password e da conta de teste `teste.e2e@*` (governance.md:34 â€” obrigatÃ³ria); (2) **purge de histÃ³rico** (`git filter-repo`/BFG) + force-push; (3) confirmar se o repo foi pÃºblico e auditar acessos. Este agente nÃ£o roda push nem rotaÃ§Ã£o.
- **PrÃ³ximo passo:** `SEC-02` (Resend no renderer) â€” P0 seguinte na fila.

---

### Ciclo 2026-09-05-1324 â€” SEC-02
- **Problema:** `notifications.ts` guardava a chave Resend em memÃ³ria do renderer e fazia `fetch` direto a `api.resend.com` â€” viola a fronteira server-side (PLR Â§4 / SECURITY.md / governance.md Â§3).
- **Causa confirmada:** `apps/desktop/src/lib/notifications.ts:20-29` (`_resendKey`/`setResendApiKey`/`getResendApiKey`) e `:59-71` (`fetch` a `api.resend.com` com `Bearer ${_resendKey}`). `setResendApiKey` sÃ³ era chamado em testes (report: "sempre consola"); `to: []` hardcoded â†’ nunca enviaria.
- **Ficheiros alterados:** `supabase/functions/notify/index.ts` (novo), `apps/desktop/src/lib/notifications.ts`, `apps/desktop/src/App.tsx` (1 linha), `apps/desktop/src/lib/notifications.test.ts`.
- **AlteraÃ§Ã£o realizada:** nova Edge Function `notify` (padrÃ£o `ai-gateway`): valida JWT via `auth.getUser`, destinatÃ¡rio = email da sessÃ£o autenticada (cliente nÃ£o escolhe destino), chave `RESEND_API_KEY` sÃ³ via `Deno.env`/Vault (`get_vault_secret`), erros do provedor genÃ©ricos ao cliente. Renderer: removidos chave+setters; `sendNotification(event, accessToken?)` chama `/functions/v1/notify` com o JWT; sem env/token â†’ modo demo (console). `App.tsx` passa `user?.accessToken`.
- **Commit:** `f26ba35 fix(SEC-02): mover envio Resend para Edge Function server-side (sem chave no renderer)` (sÃ³ este ID).
- **Testes adicionados/atualizados:** `notifications.test.ts` reescrito (8 casos): demo sem rede; sem env; falhaâ†’warn; com sessÃ£o chama `/functions/v1/notify` (URL/headers/body); **guarda "nunca contacta api.resend.com"**; erro nÃ£o-OKâ†’none; `notifyPublishCycle`; **guarda estÃ¡tico** lendo o fonte e afirmando ausÃªncia de `api.resend.com`/`RESEND_API_KEY`/`_resendKey`/setters.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes, 0 novos), `pnpm test` (0, **410/410** â€” desktop 102â†’104). `grep` confirma `setResendApiKey`/`getResendApiKey`/`api.resend.com` fora do renderer.
- **Resultado:** nenhuma chave Resend no renderer/bundle; envio passa por fronteira server-side autenticada. BÃ³nus: `to` derivado da sessÃ£o resolve o stub `to: []`.
- **Riscos/regressÃµes avaliados:** diff revisto â€” sÃ³ os 4 ficheiros; `channel` `"resend"`â†’`"email"` (consumidores: sÃ³ o teste, atualizado); CLEAN-03 (duplicaÃ§Ã£o `notifyPublishCycle`) NÃƒO tocada (ID separado). Suite verde.
- **Bloqueios / limitaÃ§Ãµes:** `deno` nÃ£o estÃ¡ instalado â†’ a Edge Function nÃ£o foi `deno check`'d nem coberta pelo typecheck do workspace (igual a `ai-gateway`/`linkedin-oauth-callback`); validada por revisÃ£o + contrato no cliente. Deploy (`supabase functions deploy notify --no-verify-jwt`) e secret `RESEND_API_KEY` no Vault = **aÃ§Ã£o humana**, nÃ£o executada.
- **PrÃ³ximo passo:** `SEC-03` (detritos `.dsh` e scripts one-off) â€” P0 seguinte.

---

### Ciclo 2026-09-05-1324 â€” SEC-03
- **Problema:** detritos de tooling commitados no produto â€” `.dsh/skills/**` (101 ficheiros de skills do agente, entrados pelo "wip" `4406966`) + 3 scripts sonda one-off (`.dsh/*.mjs`).
- **Causa confirmada:** `git ls-files .dsh` = 104 ficheiros versionados; `.dsh/` nÃ£o estava em `.gitignore`; `grep` por `\.dsh/` em ts/tsx/js/mjs/json/toml/yaml = **0 referÃªncias** no produto/config. Zero impacto de build/teste.
- **Ficheiros alterados:** `.gitignore` (+2) e 104 ficheiros `.dsh/**` deixados de versionar.
- **AlteraÃ§Ã£o realizada:** `git rm -r --cached .dsh` (desindexa mantendo o working tree â€” nÃ£o quebra o carregamento local de skills do agente) + entrada `.dsh/` no `.gitignore`. Escolhido "desindexar+ignorar" em vez de apagar do disco porque o conjunto `.dsh/skills/**` corresponde exatamente Ã s skills do harness; o objetivo (detritos fora do produto) Ã© cumprado sem efeito colateral local. Totalmente recuperÃ¡vel do histÃ³rico.
- **Commit:** `3d4ac01 fix(SEC-03): deixar de versionar detritos de tooling .dsh (skills + scripts one-off)` (sÃ³ este ID).
- **Testes adicionados/atualizados:** n/a (remoÃ§Ã£o de ficheiros sem cÃ³digo de produto). VerificaÃ§Ã£o: `git check-ignore .dsh/...` (ignorado), `Test-Path` (working tree intacto), `pnpm typecheck` (0), `pnpm test` (0, 410/410).
- **Comandos executados:** `git ls-files .dsh`; `grep \.dsh/`; `git rm -r --cached .dsh`; `git check-ignore`; `Test-Path`; `pnpm typecheck`; `pnpm test`.
- **Resultado:** produto limpo de tooling do agente; clone fresco jÃ¡ nÃ£o traz `.dsh/`. Scripts one-off (jÃ¡ saneados em SEC-01) removidos do versionamento.
- **Riscos/regressÃµes avaliados:** sem referÃªncias no produto â†’ sem regressÃ£o (confirmado por suite verde). Working tree preservado â†’ harness local intacto.
- **Bloqueios / limitaÃ§Ãµes:** como em SEC-01, o conteÃºdo persiste no **histÃ³rico** (nÃ£o Ã© segredo apÃ³s SEC-01, apenas ruÃ­do); purge de histÃ³rico nÃ£o se justifica e Ã© humano-gated. `scripts/git-guardrails.ps1` Ã© tooling de repositÃ³rio legÃ­timo e ficou FORA de scope.
- **PrÃ³ximo passo:** `PUB-01` (token LinkedIn nÃ£o chega Ã  publicaÃ§Ã£o) â€” Ãºltimo P0.

---

### Ciclo 2026-09-05-1324 â€” PUB-01 (diagnÃ³stico; **bloqueado** para revisÃ£o humana)
- **Problema:** a publicaÃ§Ã£o LinkedIn nunca recebe o token â€” o agendamento falha "sem token" para sempre; o claim "LinkedIn publish real" de `e95ae72` Ã© falso end-to-end.
- **Causa confirmada (lida no cÃ³digo):**
  - OAuth callback (`supabase/functions/linkedin-oauth-callback/index.ts`) guarda o token **cifrado no Vault** (`vault_create_secret`, nome `linkedin_token_${workspace_id}`) e sÃ³ grava `token_ref` em `integration_connections`. Correto/seguro.
  - `App.tsx:127` chama `runPublishCycle(store, workspace.id, publishToLinkedIn, now)` **sem token/authorUrn** â†’ `publishToLinkedIn` recebe `token=undefined` â†’ modo demo (`success:true, demo:true`) â†’ `scheduler.ts:111-113` marca **falha** "sem token". Todo o agendamento falha.
  - `DashboardPage.tsx:155` publicaÃ§Ã£o manual: `token={undefined} // VIA OAuth server-side (futuro)` â€” o caminho server-side nunca foi construÃ­do.
  - `OnboardingPage.tsx:114` escreve `tokenRef: appState.user.linkedinId` â€” **placeholder** (member id, nÃ£o Vault ref). AlÃ©m de fingir conexÃ£o, **corrompe o guard CSRF/replay** do callback (`index.ts:67` rejeita se `token_ref` jÃ¡ preenchido).
  - `packages/linkedin/src/oauth.ts` tem `exchangeCodeForToken` mas **sem refresh**; `token_expires_at` Ã© guardado mas nunca renovado.
- **Ficheiros alterados / Commit:** nenhum â€” nÃ£o implementado (aguarda decisÃ£o).
- **CorreÃ§Ã£o proposta (a aprovar):** nova Edge Function `linkedin-publish` (padrÃ£o `ai-gateway`/`notify`): valida JWT â†’ `is_workspace_member` â†’ lÃª `token_ref` â†’ obtÃ©m token do Vault â†’ `createPost` server-side â†’ devolve `{success,id}`; token nunca no renderer. `publishToLinkedIn` passa a cliente fino dessa funÃ§Ã£o (como `aiBridge`); scheduler/App/DashboardPage usam o caminho server-side. Remover o `tokenRef` placeholder do Onboarding. Definir estratÃ©gia de refresh/expiraÃ§Ã£o.
- **Bloqueio (por que paro):** (1) **alteraÃ§Ã£o de arquitetura server-side** â€” gatilho explÃ­cito de revisÃ£o humana; (2) **impossÃ­vel provar o fluxo completo** OAuthâ†’tokenâ†’publicaÃ§Ã£o sem credenciais LinkedIn reais + conta ligada + publicar de facto (aÃ§Ã£o externa, proibida sem aprovaÃ§Ã£o); (3) decisÃµes de design (origem da chamada, refresh, expiraÃ§Ã£o) cabem ao responsÃ¡vel.
- **PrÃ³ximo passo:** direÃ§Ã£o humana para PUB-01. Entretanto P1 (SYNC-01/02, SSI-01, E2E-01, UI-01/02/03) pode avanÃ§ar sem tocar a arquitetura LinkedIn.

---

### Ciclo 2026-09-05-1324 â€” PUB-01 (implementaÃ§Ã£o do plumbing â€” aprovado pelo operador)
- **DecisÃ£o:** operador aprovou "Implementar plumbing" (arquitetura + validaÃ§Ã£o real ficam humanas).
- **Ficheiros alterados:** `supabase/functions/linkedin-publish/index.ts` (novo), `apps/desktop/src/lib/publishService.ts`, `apps/desktop/src/lib/scheduler.ts` (param `token`â†’`accessToken`), `apps/desktop/src/App.tsx`, `apps/desktop/src/components/PublishDialog.tsx` (prop `token`â†’`accessToken`), `apps/desktop/src/DashboardPage.tsx`, `apps/desktop/src/CalendarPage.tsx`, `apps/desktop/src/OnboardingPage.tsx` (remove `tokenRef` placeholder), `apps/desktop/src/lib/publishService.test.ts`.
- **AlteraÃ§Ã£o realizada:** `publishToLinkedIn` passa a cliente fino da Edge Function `linkedin-publish` (autorizada pelo JWT da sessÃ£o; envia sÃ³ `{workspaceId,text,authorUrn}`). A funÃ§Ã£o server-side valida sessÃ£o+`is_workspace_member`, confirma ligaÃ§Ã£o `connected`, lÃª o token do Vault (`get_vault_secret` nome `linkedin_token_${ws}`), resolve autor via `/userinfo` se preciso, chama `POST api.linkedin.com/rest/posts` e sÃ³ devolve `success:true` com `x-restli-id` real. Renderer nunca vÃª o token LinkedIn. App/scheduler/dialogos passam `user?.accessToken`. Sem sessÃ£o/env â†’ demo (nÃ£o publica).
- **Commit:** `4518f88 fix(PUB-01): publicar LinkedIn via Edge Function server-side (token nunca no renderer)` (sÃ³ este ID).
- **Testes:** `publishService.test.ts` expandido (2â†’6): demo sem rede; RF-05; com sessÃ£o chama `/functions/v1/linkedin-publish` (URL/headers/body); **guarda "nunca contacta api.linkedin.com nem envia token LinkedIn"**; falha lÃ³gica; HTTP nÃ£o-OK. `scheduler.test.ts` inalterado (posicional) e verde.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, **414/414** â€” desktop 104â†’108).
- **Resultado:** caminho de publicaÃ§Ã£o passa por fronteira server-side; placeholder `tokenRef` eliminado; demo preservada.
- **Riscos/regressÃµes avaliados:** diff revisto â€” 9 ficheiros, todos servem PUB-01 (nÃ£o combina IDs). `@ghost/linkedin` mantÃ©m-se para OAuth de login (sÃ³ removido o uso direto no publish). Suite verde.
- **Bloqueios / VERIFICAÃ‡ÃƒO PENDENTE (nÃ£o posso fechar como "resolvido"):** (1) `deno` ausente â†’ Edge Function nÃ£o `deno check`'d nem no typecheck do workspace (igual Ã s outras); (2) **fluxo real OAuthâ†’tokenâ†’publicaÃ§Ã£o nÃ£o validado** â€” requer `supabase functions deploy linkedin-publish --no-verify-jwt`, secret `LINKEDIN_*`/Vault, conta LinkedIn real ligada e publicar de facto (aÃ§Ã£o externa, aprovaÃ§Ã£o humana); (3) **sem refresh de token** â€” `expires_at` Ã© verificado (falha fechada) mas nÃ£o renovado; reconexÃ£o manual necessÃ¡ria.
- **PrÃ³ximo passo:** `SYNC-01` (outbox em `createWorkspace`) â€” 1.Âº P1.

---

### Ciclo 2026-09-05-1410 â€” SYNC-01 (`createWorkspace` sem outbox)
- **Problema:** `createWorkspace` sÃ³ populava os Maps locais; nunca fazia `outbox.push`. Como o sync Ã© push-only, o workspace nunca chegava Ã  cloud â†’ `fetchWorkspaceFromCloud` nÃ£o o encontrava numa mÃ¡quina nova â†’ o onboarding repetia-se.
- **Causa confirmada (lida no cÃ³digo):** `store.ts:270-309` sem push. RestriÃ§Ãµes descobertas: (a) a tabela `workspaces` (`20260101000000`) tem **apenas** `id, name, persona, owner_id, created_at, updated_at` â€” `voice`/quota sÃ£o locais (reconstruÃ­dos com defaults em `fetchWorkspaceFromCloud`), logo o payload **nÃ£o pode** ser o `Workspace` inteiro (colunas inexistentes rebentariam o upsert Supabase); (b) o insert RLS exige `owner_id = auth.uid()` (`:95`) e um trigger cria o membro owner (`:72`).
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (interface `:46` + impl `:270`), `apps/desktop/src/OnboardingPage.tsx`, `apps/desktop/src/lib/store.test.ts`.
- **AlteraÃ§Ã£o realizada:** `createWorkspace` passa a aceitar `ownerId?: string` e faz `outbox.push({ operation:"upsert", entity:"workspace", entityId: ws.id, payload: { id, name, persona, ownerId, createdAt, updatedAt } })` â€” payload **projetado** nas colunas reais. `OnboardingPage` passa `ownerId: appState.user?.id`. `toDbRow` converte `ownerId`â†’`owner_id` e omite `undefined` (modo demo/testes sem sessÃ£o ficam verdes).
- **Commit:** `386e254 fix(SYNC-01): createWorkspace regista o workspace no outbox com owner_id` (sÃ³ este ID).
- **Testes:** `store.test.ts` +2: payload projetado contÃ©m exatamente as colunas de `workspaces` com `owner_id`; sem `ownerId` nÃ£o inventa a chave.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, **416/416** â€” desktop 108â†’110).
- **Riscos/regressÃµes avaliados:** `ownerId` opcional â†’ todos os ~30 call-sites de teste existentes inalterados e verdes; nenhuma asserÃ§Ã£o prÃ©via sobre `outboxCount`/`pendingOutbox`. Diff revisto: 3 ficheiros, todos servem SYNC-01.
- **Bloqueios / VERIFICAÃ‡ÃƒO PENDENTE:** o push e a projeÃ§Ã£o sÃ£o validados por teste unitÃ¡rio, mas o **sync real contra Postgres** (insert com `owner_id`, trigger de membro, `fetchWorkspaceFromCloud` numa mÃ¡quina nova) nÃ£o Ã© exercitÃ¡vel aqui â€” exige Supabase real + sessÃ£o + segundo dispositivo (ENV-01/E2E pendente). NÃ£o fecho como "resolvido".
- **PrÃ³ximo passo:** `SYNC-02` (cobertura do outbox para as restantes entidades).

---

### Ciclo 2026-09-05-1455 â€” SYNC-02 (outbox incompleto para entidades)
- **Problema:** o outbox sÃ³ cobria `story_bank_item`, `content_item` e (desde SYNC-01) `workspace`. Calendar, leads, contactos, media, ligaÃ§Ãµes e snapshots nÃ£o sincronizavam â€” os mÃ©todos de mutaÃ§Ã£o nÃ£o faziam `outbox.push`.
- **Auditoria de alinhamento domÃ­nioâ†”tabela (o ponto crÃ­tico, aprendido em SYNC-01):** para cada entidade verifiquei colunas reais + enums antes de escrever o push:
  - `lead` e `calendar_entry`: **batem exatamente** com as colunas (calendar apÃ³s `20260904000000_scheduled_publish` que adiciona `published_at`/`publish_error`) e **enums alinhados** â†’ push do objeto completo Ã© seguro.
  - `workspace` (update): payload **projetado** (`id,name,persona,updated_at`) â€” `voice`/quota locais, `owner_id` nÃ£o muda.
  - `contact`: **NÃƒO sincronizado aqui** â€” o enum `priority` do domÃ­nio Ã© `{high,medium,low}` mas o check da DB Ã© `{standard,high,critical}` (`20260108000000`); o default da app `"medium"` rebentaria o check em **cada** sync. Ã‰ o mapa de enums do **CRM-01** â†’ adiar o push para depois do alinhamento.
  - `media_item`: **adiado para MEDIA-01** â€” `localPath` Ã© caminho local privado + truncamento + precisa de upload/`remoteUrl` antes de sincronizar.
  - `integration_connection`: **excluÃ­do por seguranÃ§a** â€” `token_ref` Ã© gerido **server-side** pelo OAuth callback (PUB-01); um push do cliente escreveria o placeholder `"oauth_token_ref"` e corromperia o guard CSRF/replay do callback. A ligaÃ§Ã£o lÃª-se da cloud, nÃ£o se empurra.
  - `maturity_snapshot`: nÃ£o estÃ¡ em `ENTITY_TABLES` e sobrepÃµe-se a **SSI-01** â†’ tratado lÃ¡.
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (helper privado `enqueue` + 6 pushes: workspace-update, `upsertCalendarEntry`, `markCalendarPublished`, `createLead`, `updateLead`, `removeLead`), `apps/desktop/src/lib/store.test.ts` (+3).
- **Commit:** `2fca481 fix(SYNC-02): outbox cobre workspace-update, calendar_entry e lead` (sÃ³ este ID).
- **Testes:** +3 â€” workspace-update sÃ³ com colunas reais; calendar upsert+published propagados; lead insert/update/delete no outbox.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, **419/419** â€” desktop 110â†’113).
- **Riscos/regressÃµes avaliados:** `enqueue` Ã© adiÃ§Ã£o local (nÃ£o refatora pushes existentes); deletes enviam payload vazio (o `SyncEngine` ignora-o no delete); suite verde. Diff revisto: 2 ficheiros, tudo serve SYNC-02.
- **Bloqueios / VERIFICAÃ‡ÃƒO PENDENTE:** mesmo caveat de SYNC-01 â€” o push Ã© validado por teste unitÃ¡rio, mas o sync real contra Postgres (RLS `is_workspace_member`, upsert on-conflict) nÃ£o Ã© exercitÃ¡vel aqui.
- **PrÃ³ximo passo:** `SSI-01` (SSI diÃ¡rio).

---

### Ciclo 2026-09-05-1540 â€” SSI-01 (SSI diÃ¡rio ausente/incompleto) â€” **parcial**
- **Problema:** `parseSsi()` existia mas nÃ£o era usado na UI; a validaÃ§Ã£o inline aceitava **decimais** (`ProgressPage.tsx:332-333`, `OnboardingPage.tsx:35-40`); o campo do Progresso comeÃ§ava **vazio** (sem prÃ©-fill); SSI/snapshots eram **volÃ¡teis** (sem outbox).
- **Causa:** as duas UIs duplicavam a validaÃ§Ã£o com `Number()`; o `useEffect` do Progresso fazia `setSsi("")`; `computeMaturity` nÃ£o fazia push; `maturity_snapshot` nÃ£o estava em `ENTITY_TABLES`.
- **Descoberta crÃ­tica (alinhamento):** o `camelToSnake` genÃ©rico **nÃ£o trata o acrÃ³nimo** â€” `selfReportedSSI`â†’`"self_reported_s_s_i"` (coluna real: `self_reported_ssi`) e `checks`â†’`"checks"` (coluna: `checks_json`). Logo o push do snapshot usa **projeÃ§Ã£o snake_case explÃ­cita** (chaves jÃ¡-snake passam intactas pelo `toDbRow`).
- **Ficheiros alterados:** `store.ts` (`getMaturityPrefs` + push do snapshot), `packages/sync/src/map.ts` (`maturity_snapshot`), `ProgressPage.tsx` (`parseSsi` + prÃ©-fill + mensagem de erro), `OnboardingPage.tsx` (`parseSsi`), `store.test.ts` (+1).
- **Commit:** `12186ff fix(SSI-01): validacao inteira, pre-fill e persistencia/outbox do SSI` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** `parseSsi` ligado Ã s duas UIs (rejeita decimais, mostra erro, desativa o botÃ£o quando invÃ¡lido); Progresso prÃ©-preenche de `getMaturityPrefs`; `computeMaturity` faz `enqueue("insert","maturity_snapshot",â€¦)` com payload snake_case; adicionado `maturity_snapshot` ao mapa de sync.
- **Testes:** +1 (prefs persistidos; push do snapshot com `self_reported_ssi`/`checks_json`/`workspace_id`, e **sem** `self_reported_s_s_i`/`checks`). `ssi.test.ts` (6) jÃ¡ cobria `parseSsi`.
- **Comandos executados:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, **420/420** â€” desktop 114; `sync.test.ts` 7/7).
- **Riscos/regressÃµes:** o prÃ©-fill nÃ£o apaga prefs (`computeMaturity(null)` faz `?? prefs`); save do Progresso inalterado; `maturity_snapshot` Ã© aditivo no mapa.
- **PARCIAL â€” sub-itens pendentes:** (a) **"SSI nas DefiniÃ§Ãµes (R20)" nÃ£o adicionado** â€” exige decisÃ£o de UX (segundo save-path via `computeMaturity` vs o `updateWorkspace` existente); fica como follow-up explÃ­cito, nÃ£o o implemento Ã s pressas. (b) sync real do snapshot contra Postgres nÃ£o exercitÃ¡vel aqui (caveat SYNC).
- **PrÃ³ximo passo:** `E2E-01` (texto fantasma no onboarding E2E).

---

### Ciclo 2026-09-05-1610 â€” E2E-01 (texto fantasma no onboarding E2E) â€” **resolvido**
- **Problema:** `onboarding.spec.ts:11` esperava o texto `"Inicia sessÃ£o para ver os teus dados"`, que **nÃ£o existe** em lado nenhum do `LoginPage` â†’ o E2E de master falhava logo no primeiro `expect`.
- **Causa:** locator inventado. O `LoginPage` real mostra o `<h1>` "Ghost Profile" e os campos `login-email`/`login-password` (RF-01: nada de conteÃºdo antes do login).
- **VerificaÃ§Ã£o prÃ©via:** grep confirmou que **todos os outros** locators do spec existem na UI ("Bem-vindo ao Ghost Profile", "Regra de redaÃ§Ã£o", "Conta uma histÃ³ria", "Gerar primeiro rascunho", "Primeiro rascunho gerado", "Ir para o dashboard", placeholders) â€” sÃ³ a linha 11 era fantasma.
- **Ficheiro alterado:** `apps/desktop/e2e/onboarding.spec.ts`.
- **Commit:** `ca399bf test(E2E-01): substituir texto fantasma do login por locator real (h1 Ghost Profile)` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** `getByText("Inicia sessÃ£oâ€¦")` â†’ `getByRole("heading", { name: "Ghost Profile" })` (Ãºnico no ecrÃ£ de login, antes do onboarding renderizar).
- **ExecuÃ§Ã£o (prova real):** `pnpm --filter @ghost/desktop run test:e2e` â†’ **1 passed (17.0s), exit 0**. Fluxo completo verde em modo demo: login â†’ onboarding â†’ gate APPROVED â†’ sync â†’ navegaÃ§Ã£o â†’ CRM â†’ Concierge. Chromium jÃ¡ instalado no sandbox; o Playwright correu sem EPERM.
- **BÃ³nus de validaÃ§Ã£o:** prova **ENV-01** (E2E exequÃ­vel) e confirma que PUB-01/SEC-02/SYNC-01/02/SSI-01 nÃ£o partiram o boot nem o fluxo crÃ­tico.
- **Riscos/regressÃµes:** o spec estÃ¡ fora do `typecheck` (`include:["src"]`) e do `lint` (`eslint src`) â€” coberto apenas pela execuÃ§Ã£o real, que foi feita e passou.
- **Estado:** **resolvido** (validado por execuÃ§Ã£o E2E real, nÃ£o apenas estÃ¡tica).
- **PrÃ³ximo passo:** `UI-01` (azul LinkedIn proibido `#0077b5`).

---

### Ciclo 2026-09-05-1635 â€” UI-01 (azul LinkedIn proibido) â€” **resolvido**
- **Problema:** o design system GHOST proÃ­be azul LinkedIn. Havia `#0077b5` (e o azul-claro `#70b5f9`) em vÃ¡rios sÃ­tios.
- **Ficheiros alterados:** `LoginPage.tsx` (botÃ£o "Continuar com LinkedIn" + spinner + Ã­cone svg), `OnboardingPage.tsx` (banner "Perfil LinkedIn Conectado" + avatar + label), `components/Sidebar.tsx` (badge "in").
- **Commit:** `4ff5555 fix(UI-01): substituir azul LinkedIn (#0077b5/#70b5f9) por tokens GHOST` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** cores substituÃ­das por tokens GHOST (`outline-variant`, `surface-container`, `surface-container-high`, `on-surface`, `primary`, `primary-foreground`). **Apenas cores** â€” o `rounded-full` dos avatares fica para **UI-03** (nÃ£o misturo IDs).
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420). Sem testes afetados (E2E usa login por email; o banner sÃ³ renderiza com `provider==="linkedin"`).
- **VerificaÃ§Ã£o:** grep `#0077b5|#70b5f9|#0a66c2|#004182` â†’ **zero ocorrÃªncias** no `src`.
- **Estado:** **resolvido** (violaÃ§Ã£o de design system, validÃ¡vel estaticamente).
- **PrÃ³ximo passo:** `UI-02` (sombras proibidas `shadow-*`).

---

### Ciclo 2026-09-05-1655 â€” UI-02 (sombras proibidas) â€” **resolvido**
- **Problema:** o design system GHOST proÃ­be sombras (`shadow-*`). 4 ocorrÃªncias.
- **Ficheiros alterados:** `StoriesPage.tsx:275` (`shadow-2xl`), `StoriesPage.tsx:399` (`shadow-xl`), `SettingsPage.tsx:425` (`shadow-xl`), `components/ToastProvider.tsx:78` (`shadow-lg`).
- **Commit:** `a303b9f fix(UI-02): remover sombras proibidas (shadow-*) dos dialogos e toast` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** removidas as classes `shadow-*`. DiÃ¡logos/toast jÃ¡ tÃªm `border border-outline`/`border` â†’ elevaÃ§Ã£o por borda (padrÃ£o GHOST), sem sombra.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420). grep `shadow-|box-shadow|drop-shadow` â†’ **zero ocorrÃªncias**.
- **Nota operacional:** um `git commit` inicial ficou pendurado ~120s (sem hooks configurados; provavelmente o dev server do E2E retinha o shell). Repetido com `add` e `commit` separados â†’ ok.
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** `UI-03` (`rounded-full` em avatares).

---

### Ciclo 2026-09-05-1715 â€” UI-03 (`rounded-full` em avatares) â€” **resolvido**
- **Problema:** o GHOST usa `radius: 0` (cantos retos); os avatares tinham `rounded-full`.
- **Ficheiros alterados:** `OnboardingPage.tsx:207/210` (avatar `<img>` + fallback de iniciais), `components/Sidebar.tsx:205/208` (avatar `<img>` + fallback).
- **Commit:** `39f8b9e fix(UI-03): avatares com cantos retos (radius 0) - remover rounded-full` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** removido `rounded-full` dos **4 avatares** â†’ quadrados.
- **Escopo deliberado:** mantidos os `rounded-full` **nÃ£o-avatar** â€” o spinner circular do `LoginPage:134` (um spinner tem de ser redondo) e o badge pill do `AdminPage:164` (nÃ£o Ã© avatar; fora de UI-03). Fica registado como observaÃ§Ã£o de design system Ã  parte, nÃ£o misturado neste ID.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PÃ³s-verificaÃ§Ã£o:** E2E re-executado apÃ³s UI-01/02/03 â†’ **1 passed (exit 0)**; sem regressÃ£o visual no fluxo crÃ­tico.
- **Marco P1:** todos os itens P1 concluÃ­dos â€” ENV-01, PUB-01, SEC-01/02/03, SYNC-01/02, SSI-01, E2E-01, UI-01/02/03.
- **PrÃ³ximo passo:** P2. VÃ¡rios itens tocam **condiÃ§Ãµes de paragem** (RBAC-01/MEDIA-01/CRM-01/IDEM-01 â†’ arquitetura server-side/schema; METRICS-01/TEST-01 â†’ dados/DB reais). Local e seguro: DATA-01 (alinhar quota), ADMIN-01 (ApproachGuard visÃ­vel). Requer direÃ§Ã£o do operador para os bloqueados.

---

### Ciclo 2026-09-05-1740 â€” ADMIN-01 (ApproachGuard nÃ£o visÃ­vel) â€” **resolvido**
- **Problema:** o mÃ³dulo `networkingSuggestions.ts` (adaptador do ApproachGuard RF-4.2) estava testado mas **morto** â€” nunca era renderizado na UI (report: "nÃ£o renderizado em Contactos/Leads").
- **Ficheiros alterados:** `ContactsPage.tsx` (import `suggestNextAction` + linha "PrÃ³xima aÃ§Ã£o" por contacto).
- **Commit:** `9ab81a9 fix(ADMIN-01): renderizar ApproachGuard (RF-4.2) na lista de contactos` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** cada contacto mostra a prÃ³xima aÃ§Ã£o sugerida (`s.allowed` â†’ `text-on-surface`; bloqueada â†’ dourado `#e4c56a`), marcada `Â· offline`. GHOST-compliant (sem sombra, sem azul LinkedIn, cantos retos).
- **Escopo:** sÃ³ **Contactos** â€” `suggestNextAction` consome `connectionPhase`/`tier` (existem em `Contact`, nÃ£o em `Lead`); "Leads" do report nÃ£o Ã© aplicÃ¡vel sem esse estado.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420), **E2E re-executado â†’ 1 passed (exit 0)** (pÃ¡gina Contactos Ã© exercitada pelo fluxo).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** restantes P2 sÃ£o condiÃ§Ãµes de paragem â†’ apresentar diagnÃ³stico consolidado e pedir direÃ§Ã£o.

---

### Ciclo 2026-09-05-1810 â€” DATA-01 (quota 50k/100k divergente) â€” **resolvido**
- **Problema:** "dois nÃºmeros para o mesmo conceito": default do domÃ­nio `50_000` (`workspace.ts:61`, comentado "Plano Free = 50.000") + local-store `50_000`, mas MemoryStore/authService/quotaLoader usavam `100_000`.
- **DecisÃ£o do operador (inicial):** a seleÃ§Ã£o registada no `ask_user_question` veio como **"Unificar em 50_000"** â†’ implementei 50_000 (reforÃ§ado pelo comentÃ¡rio do schema "Plano Free = 50.000").
- **CORREÃ‡ÃƒO (`0a274d8`):** o operador clarificou que a intenÃ§Ã£o era **100_000** (nÃ£o reduzir a quota de quem jÃ¡ corria com 100k em MemoryStore/authService/quotaLoader). Constante corrigida para `100_000`; comentÃ¡rio do schema reconciliado. **AnÃ¡lise de regressÃ£o:** o enforcement real lÃª `workspaces.ai_quota_monthly_tokens` da DB (`ai-gateway/index.ts:156-159`), logo a constante sÃ³ afeta o valor **inicial** de workspaces novos + o fallback de reconstruÃ§Ã£o cloud; workspaces existentes mantÃªm o valor guardado. local-store subiu de 50kâ†’100k (aumento, nÃ£o regressÃ£o).
- **Bug adjacente encontrado (fora de DATA-01, aberto como DATA-02):** `authService.ts:326` reconstrÃ³i o Workspace cloud com o DEFAULT em vez de ler `row.ai_quota_monthly_tokens` â†’ mostrava o default, nÃ£o a quota real. NÃ£o corrigido em DATA-01 (fora do escopo do enum/valor); **tratado em DATA-02** (ver registo abaixo).
- **Ficheiros alterados:** `packages/domain/.../workspace.ts` (novo `export const DEFAULT_AI_QUOTA_MONTHLY_TOKENS = 50_000` + usado no `.default()`), `packages/local-store/.../repositories.ts`, `apps/desktop/src/lib/store.ts` (createWorkspace + quotaLoader), `apps/desktop/src/lib/authService.ts` (reconstruÃ§Ã£o cloud).
- **Commit:** `efa897f fix(DATA-01): unificar quota default em DEFAULT_AI_QUOTA_MONTHLY_TOKENS (50k)` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** **fonte Ãºnica de verdade** â€” todos os defaults referenciam a constante; elimina a divergÃªncia na raiz (nÃ£o sÃ³ troca de nÃºmero).
- **Testes/Comandos:** `pnpm --filter "./packages/**" -r build` (0), `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420). grep `100_000` â†’ sÃ³ em fixtures de teste (ai-gateway, store.test save explÃ­cito), nenhum default de produÃ§Ã£o.
- **Nota:** requisito real "quota por plano" (nÃ£o constante) fica como melhoria futura (TASK-06 âš ï¸); DATA-01 tratava apenas a divergÃªncia.
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** RBAC-01 (derivar papel real, fail-closed).

---

### Ciclo 2026-09-05-1830 â€” RBAC-01 (papel `owner` hardcoded) â€” **resolvido**
- **Problema:** `AdminPage.tsx:42` `const userRole: string = "owner"` â€” papel fingido; qualquer utilizador via/bloqueava aÃ§Ãµes de admin (gating decorativo). Viola a regra "no fake RBAC".
- **DecisÃ£o do operador:** derivar o papel real, **fail-closed**.
- **Ficheiros alterados:** `apps/desktop/src/AdminPage.tsx`.
- **Commit:** `52f474b fix(RBAC-01): derivar papel real do membro (fail-closed) em vez de owner hardcoded` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** `userRole = members.find(m => m.userId === currentUserId)?.role ?? null`; `canDecide = userRole!==null && DECISION_ROLES.has(userRole)`; `isOwner = userRole==="owner"`. NÃ£o-membro â†’ `null` â†’ sem permissÃµes (fail-closed).
- **PorquÃª seguro:** o `members` jÃ¡ Ã© carregado por `listWorkspaceMembers` e o UI gated estÃ¡ atrÃ¡s de `if (loading) return <LoadingState/>` (linha 126) â†’ `userRole` sÃ³ Ã© consumido com membros carregados. Em demo o membro seed tem `userId:"user-owner-default"` = o fallback de `currentUserId` â†’ continua owner; em cloud o trigger cria o membro com `auth.uid()` â†’ casa.
- **Enforcement server-side â€” PROVA (nÃ£o suposiÃ§Ã£o):** `20260906000000_billing_rbac_and_credits_ledger.sql` **linhas 11-24** definem `is_workspace_approver(ws)` = `select exists(... from public.workspace_members m where m.workspace_id=ws and m.user_id=auth.uid() and m.role in ('owner','approver'))`; **linhas 29-32** aplicam-no como policy `billing_requests_update` na tabela `public.billing_requests` (`using` + `with check`). Logo, mesmo que um cliente adulterado mostre os botÃµes, o **banco rejeita** o update sem papel approver/owner. OpÃ§Ã£o 2 (reforÃ§o server-side) jÃ¡ estÃ¡ coberta por esta migraÃ§Ã£o â†’ **nÃ£o Ã© preciso RBAC-02**.
- **LimitaÃ§Ã£o honesta:** o gating no cliente Ã© decorativo (mostra/oculta UI); a autorizaÃ§Ã£o real Ã© a policy RLS acima. Este ciclo elimina o papel *fingido*.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** CRM-01 (nova migraÃ§Ã£o a alinhar `contacts.priority` da DB â†’ domÃ­nio `{high,medium,low}`).

---

### Ciclo 2026-09-05-1855 â€” CRM-01 (enum `contacts.priority` divergente) â€” **corrigido** (verificaÃ§Ã£o pendente)
- **Problema:** domÃ­nio `Contact.priority = {high,medium,low}` (default "medium") vs DB `check in ('standard','high','critical')` (default 'standard'). SÃ³ "high" sobrepunha â†’ o upsert de contactos rebentava o check no Supabase, **bloqueando a sincronizaÃ§Ã£o de contactos** (adiada em SYNC-02 por esta razÃ£o).
- **DecisÃ£o do operador:** nova migraÃ§Ã£o a alinhar a **DB â†’ domÃ­nio** (nÃ£o reescrever a aplicada).
- **Ficheiros alterados:** NOVO `supabase/migrations/20260907000000_contacts_priority_align_domain.sql`; `supabase/tests/database/rls.test.sql` (asserÃ§Ã£o do default `'standard'`â†’`'medium'`).
- **Commit:** `94143a8 fix(CRM-01): nova migraÃ§Ã£o alinha contacts.priority da DB ao dominio (high/medium/low)` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** mapeia dados (`standard`â†’`medium`, `critical`â†’`high`), troca o check para `{high,medium,low}`, defaultâ†’`'medium'`. `local-store` **jÃ¡** usava o enum do domÃ­nio (`schema.ts:135`) â†’ nada a alterar aÃ­.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm test` (0, 420/420). **A migraÃ§Ã£o e o pgTAP nÃ£o correm no TS suite** â€” precisam de Postgres real (`supabase db` / CI).
- **VerificaÃ§Ã£o pendente:** aplicar a migraÃ§Ã£o num Postgres e correr `rls.test.sql` (nÃ£o hÃ¡ DB local no ambiente). NÃ£o reescrevi migraÃ§Ã£o aplicada; adicionei uma nova.
- **Estado:** **corrigido** (verificaÃ§Ã£o pendente de Postgres real).
- **PrÃ³ximo passo:** P2 restantes = resource-blocked (MEDIA-01/IDEM-01/METRICS-01/TEST-01) â†’ handoff; depois P3.

---

### Ciclo 2026-09-05-1920 â€” DOC-01 (comentÃ¡rio obsoleto) â€” **resolvido**
- **Problema:** `store.ts` comentava "Contactos de prioridade alta/**critical**" mas o filtro sÃ³ testava `c.priority === "high"`. Pior: `"critical"` deixou de existir no enum apÃ³s CRM-01 (`{high,medium,low}`).
- **Ficheiros alterados:** `apps/desktop/src/lib/store.ts` (sÃ³ comentÃ¡rio).
- **Commit:** `b29a886 fix(DOC-01): corrigir comentario obsoleto (referencia a 'critical' pos-CRM-01)` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** comentÃ¡rio passa a dizer `prioridade "high"` + nota `Enum do domÃ­nio: high|medium|low`. Sem mudanÃ§a de comportamento.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** CLEAN-03 (loop de eventos duplicado em `App.tsx` vs `notifyPublishCycle`).

---

### Ciclo 2026-09-05-1940 â€” CLEAN-03 (loop de notificaÃ§Ãµes duplicado) â€” **resolvido**
- **Problema:** `App.tsx` iterava `cycle.events` e chamava `sendNotification` inline, reimplementando `notifyPublishCycle` (`notifications.ts:83-94`) que ficava **por usar** (Duplicated Code).
- **Ficheiros alterados:** `apps/desktop/src/App.tsx` (import `sendNotification`â†’`notifyPublishCycle`; loop â†’ chamada Ãºnica).
- **Commit:** `4f0bdd7 refactor(CLEAN-03): usar notifyPublishCycle em vez de loop duplicado no App.tsx` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** `notifyPublishCycle(cycle, cycle.events, user?.accessToken)` â€” `runPublishCycle` devolve `{published,errors,events}`, compatÃ­vel com a assinatura. Passa a ser coberto pelos testes de `notifyPublishCycle`.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes â€” sem novo unused-import), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** CLEAN-02 (reconstruÃ§Ã£o de `Workspace` duplicada `authService.ts` vs `store.ts`).

---

### Ciclo 2026-09-05-2000 â€” CLEAN-02 (default de `VoiceConfig` duplicado) â€” **resolvido**
- **Problema:** o literal do default de voz (`{tone:"neutro", audience:"", ...}`) estava **duplicado** entre `authService.ts:325` (reconstruÃ§Ã£o cloud) e `store.ts:286` (createWorkspace) â€” "mesmos defaults voice/quota" (o quota jÃ¡ fora unificado em DATA-01).
- **Ficheiros alterados:** `packages/domain/.../workspace.ts` (novo `export const DEFAULT_VOICE_CONFIG`), `apps/desktop/src/lib/store.ts`, `apps/desktop/src/lib/authService.ts`.
- **Commit:** `cc620b0 refactor(CLEAN-02): extrair DEFAULT_VOICE_CONFIG partilhado (elimina literal duplicado)` (sÃ³ este ID).
- **AlteraÃ§Ã£o realizada:** fonte Ãºnica â€” `store` faz `{...DEFAULT_VOICE_CONFIG, ...input.voice}`, `authService` faz `voice: {...DEFAULT_VOICE_CONFIG}` (cÃ³pia, evita referÃªncia partilhada mutÃ¡vel). grep `tone: "neutro"` â†’ sÃ³ na constante.
- **Nota:** o default tem `audience:""` que falharia o `.min(1)` do schema em parse â€” mas nenhum destes caminhos faz parse (sÃ³ local-store, que usa presets de persona); comportamento preservado.
- **Testes/Comandos:** `pnpm --filter "./packages/**" -r build` (0), `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** CLEAN-01 (estado `theme` morto em `appState.ts`).

---

### Ciclo 2026-09-05-2020 â€” CLEAN-01 (estado `theme` morto) â€” **resolvido**
- **Problema:** `appState.ts` tinha `theme`/`setTheme`/`loadTheme`/`THEME_KEY` (persistÃªncia em localStorage) **sem qualquer consumidor na UI** â€” o `App.tsx:52` forÃ§a `classList.add("dark")` incondicionalmente. Speculative Generality; o merge plan lista "theme morto" em REMOVE.
- **Ficheiros alterados:** `apps/desktop/src/lib/appState.ts` (remoÃ§Ã£o).
- **Commit:** `9b180d4 refactor(CLEAN-01): remover estado theme morto (app e dark-only)` (sÃ³ este ID; 24 linhas removidas).
- **AlteraÃ§Ã£o realizada:** removidos campo `theme`, `setTheme` (tipo + impl), `loadTheme()`, `THEME_KEY`, e `theme: loadTheme()` da init. O app continua dark-only via `App.tsx:52` (comportamento real inalterado).
- **VerificaÃ§Ã£o de seguranÃ§a:** grep `theme|Theme|THEME_KEY|loadTheme|setTheme` no `src` â†’ **zero ocorrÃªncias** (nenhum consumidor perdido).
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes â€” o `_t` em appState mantÃ©m-se), `pnpm test` (0, 420/420).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** P3 concluÃ­do. Verificar se resta algo acionÃ¡vel; senÃ£o, handoff final.

---

### Ciclo 2026-09-06-0900 â€” DATA-02 (quota real ignorada na reconstruÃ§Ã£o cloud) â€” **corrigido (sÃ³ a leitura no cliente)** Â· migraÃ§Ã£o = no-op provÃ¡vel em produÃ§Ã£o Â· incidente 429 nÃ£o confirmado
- **Problema:** `authService.ts:326` (`fetchWorkspaceFromCloud`) reconstruÃ­a o Workspace vindo da cloud sempre com `DEFAULT_AI_QUOTA_MONTHLY_TOKENS`, ignorando a quota real â†’ **anulava o DATA-01 na prÃ¡tica** (qualquer workspace com quota â‰  default era sobrescrito ao reconstruir o estado a partir da cloud).
- **Causa confirmada:** a tabela `workspaces` (`20260101000000:14-21`) **nÃ£o tinha colunas de quota**; o `.select()` (`authService.ts:315`) nÃ£o as pedia e nÃ£o havia de onde ler. Ã‰ a raiz do bug adjacente sinalizado em DATA-01.
- **Descoberta associada (REVISTA):** o `ai-gateway` (`index.ts:154-163` select + `248-251` update) assume `ai_quota_monthly_tokens`/`ai_quota_used_tokens`. **No repositÃ³rio** essas colunas nÃ£o existiam â†’ `monthly=0` â†’ 429. **Mas em produÃ§Ã£o jÃ¡ existiam desde ~28/08** (ver drift abaixo), logo o 429 **provavelmente nunca aconteceu em produÃ§Ã£o**. NÃ£o confirmÃ¡vel por logs/chamada real neste ambiente (sem CLI Supabase/rede/painel).
- **Descoberta principal â€” DRIFT de schema produÃ§Ã£oâ†”repositÃ³rio:** o operador confirmou que hÃ¡ em produÃ§Ã£o uma migration `quota_and_oauth_fields` (aplicada ~28/08) que **nunca foi versionada neste repo** â€” `git log --all` nÃ£o tem qualquer rasto dela. O Supabase regista migrations aplicadas independentemente de existir `.sql` no disco. ConsequÃªncias: (1) o repo **nÃ£o Ã© fonte de verdade completa** do schema de produÃ§Ã£o; (2) a minha `20260908000000_workspace_quota.sql` foi **aplicada com sucesso mas Ã© no-op em produÃ§Ã£o** (`add column if not exists`; colunas jÃ¡ lÃ¡ estavam) â€” **inofensiva, mas redundante lÃ¡**; continua a fechar o gap no **lado do repo** (fresh `db reset`/CI `db-tests`); (3) um `supabase db reset` noutra mÃ¡quina **nÃ£o bate com produÃ§Ã£o** (faltam campos OAuth extras e podem divergir as definiÃ§Ãµes das colunas de quota).
- **DecisÃ£o do operador:** abrir como **P1**; criar branch dedicada `fix/data-quota-columns` (os 45 commits do ciclo P0â€“P3 seguem nela); migraÃ§Ã£o nova (nÃ£o reescrever aplicada).
- **Ficheiros alterados:** NOVO `supabase/migrations/20260908000000_workspace_quota.sql`; `apps/desktop/src/lib/authService.ts` (select + leitura com fallback); `apps/desktop/src/lib/store.ts` (payload SYNC-01 inclui quota); NOVO `apps/desktop/src/lib/authService.cloud.test.ts`; `apps/desktop/src/lib/store.test.ts` (asserÃ§Ã£o do payload atualizada).
- **Commit:** `35b2f04 fix(DATA-02): ler quota real do workspace na reconstrucao cloud` (sÃ³ este ID; migraÃ§Ã£o+cliente+teste inseparÃ¡veis).
- **AlteraÃ§Ã£o realizada:** migraÃ§Ã£o adiciona `ai_quota_monthly_tokens` (default 100000) e `ai_quota_used_tokens` (default 0), `add column if not exists` + check `>=0`. Cliente lÃª as colunas com fallback default/0 para linhas legado. **ai-gateway: SEM alteraÃ§Ã£o de cÃ³digo.** **Nota importante:** a correÃ§Ã£o do **cliente** (`fetchWorkspaceFromCloud` ler o valor real em vez do default) Ã© um bug **independente e real** â€” mesmo com as colunas presentes em produÃ§Ã£o, a app mostrava sempre o default; **essa parte nÃ£o Ã© no-op**. O que Ã© no-op em produÃ§Ã£o Ã© sÃ³ a criaÃ§Ã£o das colunas.
- **Testes/Comandos:** `pnpm typecheck` (0), `pnpm lint` (0, 9 warnings prÃ©-existentes, nenhum novo), `pnpm test` (0, **423/423**). **Redâ†’green demonstrado empiricamente:** com a correÃ§Ã£o em `git stash`, o teste falha (`expected 100000 to be 250000` + select sem as colunas); com a correÃ§Ã£o, passa.
- **VerificaÃ§Ã£o pendente:** (a) **confirmar o incidente** â€” `supabase functions logs ai-gateway --since 9d` ou painel â†’ procurar 429; sem isso, tratar como "nÃ£o confirmado / provavelmente nunca ocorreu". (b) **reconciliar schema produÃ§Ã£oâ†”repo** â€” `supabase db diff` contra produÃ§Ã£o (ou export do SQL Editor) para capturar `quota_and_oauth_fields` e os campos OAuth de `integration_connections` nÃ£o versionados. NÃ£o reescrevi migraÃ§Ã£o aplicada.
- **Estado:** **corrigido (apenas a leitura no cliente)**; migraÃ§Ã£o = no-op provÃ¡vel em produÃ§Ã£o; incidente 429 **nÃ£o confirmado**. ReconciliaÃ§Ã£o de schema por abrir.
- **PrÃ³ximo passo:** **reconciliar o schema de produÃ§Ã£o com o repositÃ³rio** â€” recomendo item prÃ³prio (ex. `SCHEMA-01`) mediante aprovaÃ§Ã£o do operador; requer acesso a produÃ§Ã£o (export/`db diff`) que este ambiente nÃ£o tem. NÃ£o assumir o bug ativo sem os logs.

---

### Ciclo 2026-09-06-1030 â€” SCHEMA-01 (drift schema produÃ§Ã£oâ†”repositÃ³rio) â€” **resolvido** (produÃ§Ã£o = linhagem do repo)
- **Problema:** o repositÃ³rio **nÃ£o era fonte de verdade** do schema de produÃ§Ã£o. `migration list --linked` (ANTES) confirmou: produÃ§Ã£o tinha **8 migrations de 28/08** (`20260828102919â€¦20260828103535`) **nunca versionadas neste repo** e **zero** das 23 do repo â€” duas linhagens separadas.
- **Causa:** SQL corrido diretamente (SQL Editor) contra produÃ§Ã£o; o Supabase regista migrations aplicadas independentemente de existir `.sql` no disco.
- **Sintoma concreto:** `20260108000000_contacts_priority.sql` colidia em versÃ£o com a migration aplicada em produÃ§Ã£o sob outro nome â†’ `db push`/`db reset` inconsistentes e um `db reset` noutra mÃ¡quina nÃ£o bateria com produÃ§Ã£o.
- **CorreÃ§Ã£o repo-side (commit `50d2c71`):** renomeado `20260108000000_contacts_priority.sql` â†’ `20260906500000_contacts_priority.sql` (DDL inalterado), para nÃ£o colidir com a versÃ£o aplicada em produÃ§Ã£o e correr antes de `20260907000000` (align_domain). ComentÃ¡rio de referÃªncia em `align_domain` atualizado. ValidaÃ§Ã£o local: 23 migrations, sem duplicados, zero ops destrutivas proibidas.
- **ReconciliaÃ§Ã£o EXECUTADA (2026-09-06):** CLI instalado (`supabase` v2.116.0 via npm); `login`+`link` (token no Credential Manager do Windows; nota: `link` tem de correr DENTRO do repo â€” estado em `supabase/.temp/`, gitignored). `migration list` prÃ©-reset capturou as 8 versÃµes de 28/08 (Ãºnico registo que resta delas).
- **INCIDENTE no reset (documentado):** `db reset --linked` corrido da **home** do operador (sem `config.toml`/`migrations/` â†’ contexto vazio, WARN `no files matched seed.sql`) â†’ **apagou a produÃ§Ã£o inteira e aplicou 0 migrations**. ConfirmaÃ§Ã£o destrutiva dada duas vezes (operador + prompt `[y/N]` do CLI). **RecuperaÃ§Ã£o:** `supabase db push --linked --yes` a partir do repo aplicou **as 23/23** ("Finished", exit 0).
- **VerificaÃ§Ã£o pÃ³s-reconciliaÃ§Ã£o:** `migration list` â†’ **23/23 Local=Remote** (inclui `20260906500000`); `gen types typescript --linked` (sem Docker) â†’ **22 tabelas** (`workspaces`, `workspace_members`, `contacts`, `integration_connections`, `billing_requests`, `ai_runs`, `calendar_entries`, `media_items`, `leads`, â€¦) + RPC/vault (`get_vault_secret`, `is_workspace_approver`, `is_workspace_member`, `vault_create_secret`) + `ai_quota_monthly_tokens`/`ai_quota_used_tokens` âœ“ + `contacts.priority` do domÃ­nio âœ“. `db dump` indisponÃ­vel (exige Docker; nÃ£o hÃ¡ backup prÃ©-reset â€” dados perdidos eram sÃ³ os de 28/08, sem utilizadores reais por declaraÃ§Ã£o do operador). Edge Functions nÃ£o tocadas.
- **Nota DATA-02:** apÃ³s o reset, as colunas de quota existem PORQUE a migraÃ§Ã£o `20260908000000` as criou â€” a nota "no-op em produÃ§Ã£o" deixa de se aplicar.
- **pgTAP (Passo 6): NÃƒO corrido contra produÃ§Ã£o** â€” `supabase test db` exige Docker (ausente) e os testes criam users fake (`alice`/`bob`) em `auth.users`. SÃ­tio certo: CI `db-tests` (DB efÃ©mera) ao abrir o PR, ou Docker local.
- **Artefacto Ã  parte:** `supabase.zip` (50 KB, untracked) e `$USERPROFILE\supabase\` (resÃ­duo do link na home) â€” nÃ£o commitados; apagar.
- **Estado:** **resolvido** â€” produÃ§Ã£o = linhagem do repo; fonte de verdade Ãºnica restaurada.
- **PrÃ³ximo passo:** abrir PR (dispara CI com gitleaks+pgTAP sobre as 23 migrations); investigar 429 do ai-gateway via logs agora que o schema estÃ¡ limpo; deploy das Edge Functions quando ativados os segredos (SEC-02/PUB-01).

---

### Ciclo 2026-09-09-2320 â€” RLS-01 (upsert/returning de `workspaces` sempre 42501 â€” dono invisÃ­vel antes do trigger) â€” **resolvido** (verificado em produÃ§Ã£o real)
- **Descoberta (origem: validaÃ§Ã£o E2E do DEPLOY-01):** INSERT em `workspaces` via PostgREST com o token do utilizador devolvia **42501** mesmo cumprindo `owner_id = auth.uid()`. Isto **quebraria o onboarding/sync real da app**: o `SupabaseGateway.upsert()` (`packages/sync/src/gateway.ts:42`) usa `Prefer: resolution=merge-duplicates` â†’ `INSERT ... ON CONFLICT DO UPDATE`, e qualquer `insert(...).select()` (ex.: criaÃ§Ã£o de workspace) usa `return=representation`.
- **HipÃ³teses excluÃ­das com evidÃªncia (nÃ£o eram a causa):** env vars partidas na Vercel (jÃ¡ corrigidas; bundle limpo); **JWT signing keys assimÃ©tricas** (red herring â€” header do token `ES256/kid` vs anon `HS256` levou por um caminho errado; provado que o PostgREST ACEITA o token: token-lixo â†’ 401 PGRST301, token do user â†’ 200; RPC de diagnÃ³stico revelou `current_user=authenticated` e `auth.uid()` a resolver o sub correto; `auth.uid()` jÃ¡ Ã© a versÃ£o canÃ³nica que lÃª ambos os GUCs; **o dashboard NÃƒO oferece rollback** â€” a key `in_use` nÃ£o pode ir para standby; nada foi revogado). Drift de policies tambÃ©m excluÃ­do: `pg_policies` em produÃ§Ã£o = repo (`workspace_owner_insert` com `with_check (owner_id = auth.uid())` presente e a PASSAR â€” insert simples via REST â†’ 201).
- **Causa raiz (provada server-side em produÃ§Ã£o, mesmo session/claims):** a policy de SELECT `workspace_members_select` = `using (is_workspace_member(id))` depende da linha em `workspace_members` criada pelo trigger **AFTER INSERT** (`trg_workspace_add_owner`). Comandos que verificam visibilidade da prÃ³pria linha (`ON CONFLICT DO UPDATE`; `RETURNING`/`return=representation`) avaliam a policy **antes** de a membership existir â†’ galinha-e-ovo â†’ 42501. A/B exato: INSERT simples â†’ 201 âœ“; UPSERT/RETURNING com os mesmos dados â†’ 42501 âœ— (tanto via PostgREST como `set local role authenticated` + claims no `psql` remoto).
- **CorreÃ§Ã£o (migraÃ§Ã£o nova, aditiva, nÃ£o reescreve aplicadas):** `20260909000000_workspace_select_owner.sql` â€” drop+create da policy SELECT com `using (public.is_workspace_member(id) or owner_id = auth.uid())`. O dono passa a ver SEMPRE o prÃ³prio workspace (todo o dono Ã© membro via trigger; a diferenÃ§a sÃ³ abre a janela prÃ©-trigger e os casos de visibilidade na inserÃ§Ã£o). **Zero alteraÃ§Ãµes de cÃ³digo na app** (gateway mantÃ©m-se).
- **Deploy:** `supabase db push --linked` aplicado em produÃ§Ã£o (24/24 migrations) **com aprovaÃ§Ã£o explÃ­cita do operador**.
- **VerificaÃ§Ã£o REAL pÃ³s-fix (via PostgREST com token do user de teste):** upsert linha nova â†’ **201** âœ“; upsert da mesma linha (ramo conflito â†’ DO UPDATE) â†’ **200** âœ“; `insert` com `return=representation` â†’ **201 + linha completa** âœ“ (quota 100000/0 visÃ­vel); leitura autenticada devolve os workspaces do dono âœ“. Dados de probe apagados em seguida (`delete` admin; contagem final 0 workspaces, `auth.uid`/policies inalteradas; funÃ§Ã£o de diagnÃ³stico `debug_jwt_claims` removida do `public`).
- **Fecho cruzado:** a **verificaÃ§Ã£o pendente do SYNC-01** ("o sync real contra Postgres, upsert on-conflict, nÃ£o Ã© exercitÃ¡vel aqui") fica **feita** â€” e encontrou um bug real que os testes unitÃ¡rios nÃ£o podiam ver.
- **Commits:** `eba91c7 fix(RLS-01): policy select de workspaces inclui owner direto (desbloqueia upsert e returning no gateway)` e docs (este ficheiro, sÃ³ este ID).
- **Estado:** **resolvido**.
- **PrÃ³ximo passo:** DEPLOY-01 â€” validaÃ§Ã£o UI pelo operador + aprovaÃ§Ã£o de merge do PR.

---

### Ciclo 2026-09-09-2340 â€” CI-01 (job E2E da CI falha â€” packages internos nÃ£o construÃ­dos) â€” **corrigido** (verificaÃ§Ã£o: PR #1 re-execuÃ§Ã£o)
- **Problema:** no primeiro PR real (#1), o job **E2E (Playwright)** falhou no CI â€” 3 retries do `onboarding.spec.ts` com "element(s) not found" no heading Ghost Profile. Nos outros checks: typecheck/lint/test **âœ“**, **pgTAP âœ“ (primeira execuÃ§Ã£o de sempre â€” verde, testou as 24 migrations incluindo a RLS-01)**, build âœ“; gitleaks âœ— (dÃ©bito conhecido do SEC-01 â€” segredos no histÃ³rico, rotaÃ§Ã£o/purge humanos).
- **Causa (log do job):** `[vite] Failed to resolve entry for package "@ghost/domain"` (+ ai-gateway, concierge) â€” o `webServer` do Playwright arranca o Vite que resolve as deps de workspace pelo `main`/`exports` â†’ aponta para `dist/` dos pacotes internos, que um checkout limpo da CI **nÃ£o tem**. O job de typecheck constrÃ³i-os (linha 47); o job `e2e` nÃ£o. Localmente passou sempre porque os `dist/` ficam de builds anteriores â€” mesma famÃ­lia do TS2307 do Vercel (DEPLOY-01): o repo nÃ£o tinha um Ãºnico sÃ­tio que garantisse "packages construÃ­dos antes de correr o desktop".
- **CorreÃ§Ã£o:** passo idÃªntico ao do typecheck adicionado ao job `e2e` antes de `pnpm run test:e2e` (7 builds: domain, content-engine, ai-gateway, analytics, concierge, sync, linkedin).
- **Ficheiros:** `.github/workflows/ci.yml` (job e2e +2 linhas).
- **Commits:** `8faa79c` fix(CI-01) e docs (este registo; sÃ³ este ID).
- **VerificaÃ§Ã£o pendente:** re-execuÃ§Ã£o do CI no PR #1 â€” E2E deve ficar verde.
- **Estado:** **corrigido** (pendente de verde na CI).
- **PrÃ³ximo passo:** confirmar E2E verde no PR #1 e fazer merge (aprovaÃ§Ã£o jÃ¡ dada pelo operador).

---

## Tabela de estado

| ID | Problema | Prioridade | Estado |
|---|---|---:|---|
| ENV-01 | `node_modules` corrompido / EPERM | P0 | **resolvido** (install/typecheck/lint/test reais; **E2E verde** desde E2E-01) |
| SEC-01 | Credenciais e URLs sensÃ­veis commitadas | P0 | **resolvido** (working tree; histÃ³rico remoto exige rotaÃ§Ã£o+purge humanos) |
| SEC-02 | Resend no renderer | P0 | **resolvido** (Edge Function `notify`; deploy+Vault pendentes humanos) |
| SEC-03 | Detritos `.dsh` e scripts one-off | P0 | **resolvido** (desindexado + gitignore; working tree preservado) |
| PUB-01 | Token LinkedIn nÃ£o chega Ã  publicaÃ§Ã£o | P0 | **corrigido** (plumbing server-side; verificaÃ§Ã£o pendente: deploy+OAuth real+refresh) |
| SYNC-01 | `createWorkspace` sem outbox | P1 | **corrigido** (push projetado + owner_id; verificaÃ§Ã£o de sync real Postgres **concluÃ­da via RLS-01** â€” revelou e corrigiu o 42501 no upsert) |
| SYNC-02 | Outbox incompleto para entidades | P1 | **corrigido** (workspace-update/calendar/lead; contactâ†’CRM-01, mediaâ†’MEDIA-01, connectionâ†’server-managed, snapshotâ†’SSI-01) |
| SSI-01 | SSI diÃ¡rio ausente/incompleto | P1 | **parcial** (validaÃ§Ã£o+prÃ©-fill+outbox feitos; R20 "SSI nas DefiniÃ§Ãµes" + sync real pendentes) |
| E2E-01 | Texto fantasma no onboarding E2E | P1 | **resolvido** (locator real; E2E executado e verde 17s) |
| UI-01 | Azul LinkedIn proibido | P1 | **resolvido** (`#0077b5`/`#70b5f9` â†’ tokens GHOST; zero ocorrÃªncias) |
| UI-02 | Sombras proibidas | P1 | **resolvido** (`shadow-*` removidos; elevaÃ§Ã£o por borda) |
| UI-03 | `rounded-full` em avatares | P1 | **resolvido** (4 avatares quadrados; spinner/badge nÃ£o-avatars preservados) |
| DATA-02 | Quota real ignorada na reconstruÃ§Ã£o cloud | P1 | **corrigido (sÃ³ leitura no cliente)**; migraÃ§Ã£o = **no-op provÃ¡vel em produÃ§Ã£o** (colunas jÃ¡ existiam desde ~28/08 via `quota_and_oauth_fields`, nunca versionada no repo); incidente 429 **nÃ£o confirmado**; revelou **drift schema produÃ§Ã£oâ†”repo** por reconciliar |
| SCHEMA-01 | Drift schema produÃ§Ã£oâ†”repo (migration nÃ£o versionada) | P1 | **resolvido** (renomeaÃ§Ã£o `50d2c71` + reset incidente recuperado + **23/23 migrations aplicadas** e verificadas via `gen types`; pgTAP na CI ao abrir PR) |
| DEPLOY-01 | Deploy Vercel falhava (TS2307: build sem pacotes internos) | P1 | **resolvido no preview** (`vercel.json` `17b7275` + `.vercelignore` `c08bc87` + guard env vars `4134745`; Root Directory corrigido; env vars recriadas por API; **22/22 tabelas OK via anon/PostgREST**; deploys automÃ¡ticos GitHubâ†’preview Ready ~45s). Falta: login+UI nos mÃ³dulos (user de teste â€” rate-limiter Supabase bloqueou signUp; criar no dashboard c/ Auto Confirm) e **aprovaÃ§Ã£o de merge** para produÃ§Ã£o. Incidente separado: deploy produÃ§Ã£o `r7dfaifko` (redeploy c/ env snapshot antiga) serve app velha c/ login quebrado em `*.vercel.app` â€” zero exposiÃ§Ã£o de dados (URL invÃ¡lida = sem ligaÃ§Ã£o Ã  BD); merge substitui |
| RLS-01 | SELECT de `workspaces` sÃ³ por membership â†’ upsert/`RETURNING` sempre 42501 (onboarding quebrado em produÃ§Ã£o) | P1 | **resolvido** (policy com `or owner_id = auth.uid()` em `20260909000000`, aplicada em produÃ§Ã£o; upsert/DO UPDATE/representation verificados 201/200/201+linha via PostgREST real) |
| CI-01 | Job E2E da CI sem build dos packages internos â†’ Vite nÃ£o resolve `@ghost/*` (passava local por `dist/` residuais) | P2 | **corrigido** (passo de build igual ao typecheck no job e2e; verde por confirmar na re-execuÃ§Ã£o do PR #1; pgTAP verde na 1.Âª execuÃ§Ã£o) |
| MEDIA-01 | Media sem outbox e `localPath` truncado | P2 | **bloqueado** (arquitetura: upload p/ Supabase Storage â†’ `remoteUrl`; truncamento Ã© sintoma) |
| RBAC-01 | Papel `owner` hardcoded | P2 | **resolvido** (papel real derivado, fail-closed; enforcement real = RLS) |
| DATA-01 | Quotas 50k/100k divergentes | P2 | **resolvido** (constante Ãºnica `DEFAULT_AI_QUOTA_MONTHLY_TOKENS`=**100k**, corrigido em `0a274d8`) |
| IDEM-01 | IdempotÃªncia apenas em memÃ³ria | P2 | **bloqueado** (arquitetura: lock persistente partilhado + idempotency-key na API LinkedIn) |
| TEST-01 | pgTAP sem casos approver/billing | P2 | **bloqueado** (validaÃ§Ã£o: precisa Postgres real p/ correr pgTAP; escrever Ã s cegas nÃ£o Ã© verificÃ¡vel) |
| CRM-01 | Mapa de enums ausente | P2 | **corrigido** (migraÃ§Ã£o nova DBâ†’domÃ­nio; pgTAP atualizado; verificaÃ§Ã£o pendente Postgres real) |
| ADMIN-01 | ApproachGuard nÃ£o visÃ­vel | P2 | **resolvido** (`suggestNextAction` renderizado em Contactos; E2E verde) |
| METRICS-01 | MÃ©tricas apenas manuais/zero | P2 | **bloqueado** (recursos: LinkedIn Analytics API + creds reais; anÃ¡logo a PUB-01) |
| CLEAN-01 | Theme morto | P3 | **resolvido** (estado/setTheme/loadTheme removidos; app dark-only) |
| CLEAN-02 | Workspace duplicado | P3 | **resolvido** (`DEFAULT_VOICE_CONFIG` partilhado; quota jÃ¡ unificado em DATA-01) |
| CLEAN-03 | Loop de notificaÃ§Ãµes duplicado | P3 | **resolvido** (`App.tsx` usa `notifyPublishCycle`) |
| DOC-01 | ComentÃ¡rio obsoleto | P3 | **resolvido** (comentÃ¡rio alinhado com o filtro + enum pÃ³s-CRM-01) |

---

## Resumo de encerramento (sessÃ£o de loop)

**VerificaÃ§Ã£o cumulativa final (execuÃ§Ã£o real, nÃ£o estÃ¡tica):** `pnpm install` limpo (exit 0, sem EPERM) Â· `pnpm --filter "./packages/**" -r build` (0) Â· `pnpm typecheck` (0) Â· `pnpm lint` (0 erros, 9 warnings prÃ©-existentes) Â· `pnpm test` **420/420** Â· `test:e2e` **Chromium real, 1 passed**.

**Por prioridade:**
- **P0** (ENV-01, SEC-01/02/03): resolvido.
- **P1** (PUB-01, SYNC-01/02, SSI-01, E2E-01, UI-01/02/03): resolvido/corrigido.
- **P2** (ADMIN-01, DATA-01, RBAC-01, CRM-01): resolvido/corrigido. **Bloqueados (recursos reais):** MEDIA-01, IDEM-01, METRICS-01, TEST-01.
- **P3** (DOC-01, CLEAN-01/02/03): resolvido.

**PendÃªncias de aÃ§Ã£o humana (nÃ£o executÃ¡veis neste ambiente):**
1. **SEC-01**: rotaÃ§Ã£o da password exposta + purge do histÃ³rico remoto (`e95ae72` estÃ¡ em `origin/master`).
2. **SEC-02 / PUB-01**: `supabase functions deploy notify|linkedin-publish --no-verify-jwt` + secrets no Vault + OAuth LinkedIn real + publicaÃ§Ã£o numa conta real.
3. **CRM-01 / SYNC / SSI**: aplicar migraÃ§Ãµes num Postgres real, correr `rls.test.sql` (pgTAP) e validar o outbox contra a cloud.
4. **MEDIA-01 / IDEM-01 / METRICS-01**: decisÃµes de arquitetura (upload/storage, lock persistente, ingestÃ£o de mÃ©tricas) â€” fora do escopo local.
5. **Bug adjacente (por abrir, a pedido do operador):** `authService.ts:326` reconstrÃ³i Workspace cloud com o default em vez de ler `row.ai_quota_monthly_tokens`.

**Commits da sessÃ£o:** 44 (todos locais; **nada foi feito push**).
