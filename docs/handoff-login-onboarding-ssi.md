# Handoff — Login, Onboarding e SSI (2026-09-02)

**Branch:** `security-audit-2026-09-01` · **Remote:** `origin` (https://github.com/academy-crypto/linkedinghost.git)
**Últimos commits no topo:** `2048ed0` (schema priority), `1d36bcb` (AlertCard), `8f0cb71` (rate limiting), `12c939b` (tema), `1392b52` (media upload), `a50d927` (email).

Este ficheiro é o handoff para o próximo agente. A investigação completa (com citações file:line) está em `docs/research-login-onboarding-ssi.md` — **ler primeiro**.

---

## 1. Problema original (do utilizador, PT)

1. "Sempre que faço login, o onboarding é re-pedido a preencher os dados" — deveria ser **apenas para contas novas**.
2. O SSI deveria ser inserido **diariamente numa área dedicada** para atualizar dados.
3. "Depois de fazer login aparece uma tela branca ou preta" — após preencher todas as etapas do onboarding, em vez de redirecionar para o dashboard.

## 2. O que foi feito NESTA sessão (não commitado)

### 2a. Bug 1 resolvido: tela preta após completar o onboarding (FIX APLICADO E VALIDADO)

**Causa raiz:** `OnboardingPage.tsx:48` chama `appState.setWorkspace(ws)` **a meio** do `handleGenerate` (antes de `setDraft` na linha 81). Como o `App.tsx` decidia pelo `if (!workspace)`, ao preencher o workspace o App desmontava o OnboardingPage e trocava para o shell — mas o `page` continuava `"onboarding"`, que **não tem caso no switch do shell** (`App.tsx:104-116`). Resultado: sidebar visível + `<main>` vazio = tela preta.

**Fix em `apps/desktop/src/App.tsx` (linhas ~78-86):** o gate passou de `if (!workspace)` para `if (page === "onboarding")`. Assim o OnboardingPage permanece montado até o utilizador clicar "Ir para o dashboard" (que faz `setPage("dashboard")` → shell com DashboardPage).

**Validação:** `scripts/diag-fix.mjs` (demo) — fluxo completo login → onboarding → "Primeiro rascunho gerado" → "Ir para o dashboard" → **Dashboard com conteúdo** (`Auditoria do perfil` / `Conta: ...`), zero erros de console/page.

### 2b. Bug 2 resolvido: onboarding re-pedido em cada arranque (FIX APLICADO E VALIDADO)

**Causa raiz:** nenhuma persistência. `createAppStore()` → `new MemoryStore()` (RAM volátil, `store.ts:930-931`, comentário 190-194), `workspace: null` e `user: null` por omissão no arranque (`appState.ts`), sem `getSession()`/`onAuthStateChange`, sem `getWorkspace` após login, `workspace_members` nunca consultado.

**Fixes aplicados (4 ficheiros):**

| Ficheiro | O quê |
|---|---|
| `apps/desktop/src/lib/authService.ts` | Cliente Supabase singleton (`getClient`), `restoreSession()` (`getSession`), `subscribeAuth()` (`onAuthStateChange`), `fetchWorkspaceFromCloud(user)` (consulta `workspace_members` → `workspaces`, reconstrói `Workspace` com voice/quotas default). `signIn/signUp/signOut` mantêm `createClient` próprio (compatibilidade com testes que manipulam `import.meta.env`). |
| `apps/desktop/src/lib/appState.ts` | Persistência de `user` (sem accessToken) + `workspace` em `localStorage` (`ghost.session` / `ghost.workspace`), carregadas no init; `setWorkspace` aceita `null` e limpa a chave; `setUser(null)` limpa a chave. |
| `apps/desktop/src/App.tsx` | `useEffect` de arranque: se há `user+workspace` persistidos salta o onboarding (`setPage("dashboard")`); valida sessão com `restoreSession()`; `subscribeAuth` limpa user no logout externo; `handleSignOut` também limpa `workspace`. |
| `apps/desktop/src/LoginPage.tsx` | Novo `afterAuth(user)`: `setUser` + (se não demo) `fetchWorkspaceFromCloud` → se existir workspace, `setWorkspace` + `setPage("dashboard")` (conta existente salta onboarding); se não, fica no onboarding (conta nova). |

**Validação:** `scripts/diag-persist.mjs` (demo) — Ciclo 1 (login → onboarding → gerar → dashboard, `session=OK workspace=OK` no localStorage) → **reload** → onboarding **NÃO** voltou, dashboard visível. Testes unitários desktop: **98/98 passam** (`pnpm --filter @ghost/desktop test`). Typecheck desktop: **limpo** (`tsc --noEmit`).

## 3. Ainda em aberto

1. **SSI diário numa área dedicada** — já existe campo no Onboarding (passo 1) e no `ProgressPage.tsx:274-311` ("Dados opcionais"), mas: não é persistido em disco (só `MemoryStore.maturityPrefs`), falta nas Definições (achado S1), o campo no Progresso começa sempre vazio, aceita decimais (P2), e o helper `parseSsi()` (`src/lib/ssi.ts:11`) não está ligado à UI. Ver detalhes em `docs/research-login-onboarding-ssi.md` §3 e §5.3.
2. **Persistência real em disco** — o MemoryStore não persiste entre arranques (só o que pus em localStorage: user+workspace). As stories/redaction rules/SSI ainda se perdem no reload. A persistência completa real está desenhada para o lado Rust/Tauri com `@ghost/local-store` (SQLite cifrado), mas **não implementado** (`src-tauri/src/lib.rs` só tem `greet`).
3. **Sync do workspace nunca chega à cloud** — `createWorkspace` (`store.ts:245-284`) **não faz push ao outbox** (ao contrário de `createStory`, linha 324). Por isso `fetchWorkspaceFromCloud` só encontra workspaces criados por outro meio. Se o objetivo for "conta existe na cloud → login salta onboarding", é preciso que `createWorkspace` enfileire no outbox (payload compatível com tabela `workspaces`).
4. **Teste E2E desatualizado** — `apps/desktop/e2e/onboarding.spec.ts:11` espera o texto `"Inicia sessão para ver os teus dados"` que **não existe** na LoginPage atual (o texto real é `"E-mail Corporativo"`). O E2E falha aí. Atualizar o spec e validar o fluxo completo (incluindo o novo comportamento pós-login).
5. **Scripts de diagnóstico** — `apps/desktop/scripts/diag-*.mjs` (diag-fix, diag-persist, diag-postlogin, diag-login-existing, diag-signup, diag-full) são one-off. Podem ser removidos ou mantidos como ferramenta de regressão; não fazem parte do produto.
6. **CSS: `divide-y`** — já resolvido globalmente por `styles.css` (`* { border-color: var(--color-border, #45474a) }` em `@layer base`). Não mexer em `divide-y` específico.

## 4. Notas operacionais / armadilhas

- **Vite dev crasha com EBUSY** quando um ficheiro é editado enquanto o servidor está a correr (file watcher do Windows apanha o `.tmpdir` da edição). **Estratégia: terminar todas as edições com o Vite parado; só arrancar para testar.**
- **`.env.local` na raiz sobrepõe o `.env`** (`envDir: "../../"` em `vite.config.ts`). Para testar em modo demo: criar `.env.local` com `VITE_SUPABASE_URL=`, `VITE_SUPABASE_ANON_KEY=`, `VITE_DEMO_MODE=true`, reiniciar Vite, e **apagar depois**.
- O Supabase real (`grpxjyubijnueirmoinp.supabase.co`) tem **confirmação de email ativa** — contas criadas por `signUp` não conseguem `signIn` até confirmar ("Email not confirmed"). Usar modo demo para testes de UI; para testes cloud usar conta já confirmada ou aceitar o fluxo de erro.
- Credenciais/push: Windows Credential Manager (helper `manager`) já autentica; `git push` funciona (confirmado). Não expor `VITE_SUPABASE_ANON_KEY` nem `AI_PROVIDER_API_KEY` em commits.
- Aprovações de sandbox desativadas: não pedir `sandbox_permissions`. Ambiente danger-full-access.

## 5. Próximos passos sugeridos (prioridade)

1. **(Crítico)** Ligar o `createWorkspace` ao outbox + confirmar que `fetchWorkspaceFromCloud` devolve o workspace real para contas existentes (teste com conta confirmada na cloud).
2. Atualizar `e2e/onboarding.spec.ts` (texto de login) e correr `test:e2e` para cobrir o novo fluxo.
3. SSI diário: campo nas Definições (R20), pré-preenchido no Progresso, usar `parseSsi()` (P2/R21), decidir 1 vs 4 componentes (RF-3.3/Fase C).
4. Decidir commit: as alterações de App.tsx/LoginPage/appState/authService estão **não commitadas** e misturadas com trabalho pré-existente do mesmo ficheiro App.tsx (dark-only shell, tema removido) — separar com cuidado antes de `git add`.

## 6. Suggested skills (para o próximo agente)

- `research` — continuar investigações (SSI, persistência local, sync) contra código-fonte; guardar em `docs/`.
- `diagnosing-bugs` — para a questão do SSI diário/desaparecido e para confirmar o comportamento da cloud com conta real.
- `code-review` — revisar os 4 ficheiros alterados nesta sessão antes do commit.
- `setup-pre-commit` — o guardrail pré-commit existente (typecheck+lint+tests+secret scan) já passa; rever apenas se novos ficheiros forem adicionados.
- `tdd` — para o `createWorkspace` → outbox e para `fetchWorkspaceFromCloud` (testes com gateway fake).
