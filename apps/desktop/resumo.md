proposta aceite
3:09 PM
Sidebar.tsx
Sidebar.tsx
DashboardPage.tsx
DashboardPage.tsx
onboarding.ts
onboarding.ts
App.tsx
App.tsx
LoginPage.tsx
onboarding.test.ts
…\linkedinghost > pnpm --filter @ghost/desktop run test
<truncated 457 lines>
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App

stdout | src/App.authEvents.test.tsx > Sintoma reportado: a app salta sozinha para o dashboard durante edição > H4/CLIENT-01: signIn/signUp reutilizam o cliente singleton — nunca um createClient extra
[notifications] ciclo sem eventos para notificar

stderr | src/App.authEvents.test.tsx > Sintoma reportado: a app salta sozinha para o dashboard durante edição > H4/CLIENT-01: signIn/signUp reutilizam o cliente singleton — nunca um createClient extra
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to AppShell inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App

stderr | src/App.authEvents.test.tsx > Sintoma reportado: a app salta sozinha para o dashboard durante edição > H4/CLIENT-01: signIn/signUp reutilizam o cliente singleton — nunca um createClient extra
Warning: An update to AppShell inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App
Warning: An update to DashboardPage inside a test was not wrapped in act(...).

When testing, code that causes React state updates should be wrapped into act(...):

act(() => {
  /* fire events that update state */
});
/* assert on the output */

This ensures that you're testing the behavior the user would see in the browser. Learn more at https://reactjs.org/link/wrap-tests-with-act
    at DashboardPage (C:\Dev\linkedinghost\apps\desktop\src\DashboardPage.tsx:24:57)
    at div
    at main
    at div
    at AppShell (C:\Dev\linkedinghost\apps\desktop\src\App.tsx:40:53)
    at ToastProvider (C:\Dev\linkedinghost\apps\desktop\src\components\ToastProvider.tsx:8:26)
    at App

 ✓ src/App.authEvents.test.tsx (6 tests) 5078ms
   ✓ Sintoma reportado: a app salta sozinha para o dashboard durante edição > TOKEN_REFRESHED (renovação horária de sessão) NÃO pode mudar a página atual  3949ms
   ✓ Sintoma reportado: a app salta sozinha para o dashboard durante edição > SIGNED_IN re-emitido para o MESMO utilizador (cross-tab / cliente extra) NÃO pode navegar  455ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/stores/onboarding.test.ts > onboarding store > LEAK-01: isolamento de dados do onboarding por utilizador
ReferenceError: localStorage is not defined
 ❯ src/stores/onboarding.test.ts:62:5
     60|   it("LEAK-01: isolamento de dados do onboarding por utilizador", () =…
     61|     // 1. Utilizador A preenche onboarding
     62|     localStorage.setItem("ghost.session", JSON.stringify({ id: "user-a…
       |     ^
     63|     useOnboardingStore.getState().setAccount("Marca Alpha", "P1", "Obj…
     64|     

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯

 FAIL  src/stores/onboarding.test.ts > onboarding store > resetOnboarding remove a chave do utilizador ativo do localStorage
ReferenceError: localStorage is not defined
 ❯ src/stores/onboarding.test.ts:88:5
     86| 
     87|   it("resetOnboarding remove a chave do utilizador ativo do localStora…
     88|     localStorage.setItem("ghost.session", JSON.stringify({ id: "user-g…
       |     ^
     89|     useOnboardingStore.getState().setAccount("Marca Gamma", "P2", "Obj…
     90|     

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/2]⎯


 Test Files  1 failed | 22 passed (23)
      Tests  2 failed | 185 passed (187)
   Start at  15:14:56
   Duration  8.90s (transform 10.81s, setup 0ms, collect 38.97s, tests 6.48s, environment 1.54s, prepare 9.24s)

C:\Dev\linkedinghost\apps\desktop:
[ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL] @ghost/desktop@0.0.1 test: `vitest run`
Exit status 1
onboarding.ts
onboarding.test.ts
onboarding.test.ts
onboarding.test.ts
LoginPage.tsx
App.tsx
App.tsx
App.tsx
3:09 PM
@current_problems
 conitnue a operação 
3:22 PM
O pre-commit hook está a correr typecheck em todos os packages. Vou aguardar.

A aguardar o pre-commit hook (typecheck em todos os packages + testes + scan de segredos)...

Commit b205a05 registado com sucesso. ✅

Resumo do que foi concluído
O pre-commit hook correu typecheck em todos os packages + 187 testes + scan de segredos — tudo verde. O commit foi registado:

b205a05  fix(LEAK-01/MOCK-01): isolamento cross-user no onboarding,
         eliminar mocks Dashboard/Sidebar, purga onboarding em logout
         e troca de conta
O que foi corrigido neste commit
Bug	Ficheiro	Correcção
LEAK-01	onboarding.ts	userScopedStorage com chave ghost.onboarding.v1:{uid} — dados de onboarding nunca vazam entre contas
MOCK-01 SSI	Sidebar.tsx	Badge "SSI 82" estático removido; badge dinâmico só aparece se ssi != null
MOCK-01 Tokens	DashboardPage.tsx	42.000/100.000 e Claude 3.7 Sonnet substituídos pelos valores reais do workspace
MOCK-01 Engajamento	DashboardPage.tsx	8.4% e gráfico fixo substituídos por cálculo sobre engagements reais ou estado vazio honesto
MOCK-01 Auditoria	DashboardPage.tsx	Fallback ?? 88 removido; score null exibe "—"
RELOAD-01 / CROSS-USER	App.tsx	resetOnboarding() chamado em SIGNED_OUT, troca de conta e handleSignOut manual
RELOAD-01	LoginPage.tsx	afterAuth demo-path chama bindUser + setWorkspace(null) + resetOnboarding() antes de hidratar
O branch está 7 commits à frente do origin/master. Quando quiseres fazer push, está pronto.

3:22 PM
@current_problems
 preciamso corrigir esse erro antes do push
3:26 PM
Pre-commit hook a correr. Aguardo:

A aguardar o pre-commit hook completo...

Commit d6ec7d4 registado. ✅ 187/187 testes verdes, 0 erros de tipagem.

O que foi corrigido
Causa raiz: O Vitest 3.x expõe ./globals como um export de tipos plano (globals.d.ts), não como um subdiretório com index.d.ts. O TSC ao encontrar "vitest/globals" em compilerOptions.types procura node_modules/vitest/globals/index.d.ts — que não existe — e lança o erro 503 (TS2688).

Solução aplicada em 2 ficheiros:

Ficheiro	Alteração


tsconfig.json
Removido "vitest/globals" do array types


src/vitest.d.ts
Criado com /// <reference types="vitest/globals" /> — mecanismo correcto para Vitest 3.x
A triple-slash reference é incluída automaticamente pelo "include": ["src"] do tsconfig, tornando vi, describe, it, expect disponíveis em todos os ficheiros .test.ts sem erros.

O branch está agora 8 commits à frente do origin/master, todos limpos. Podes fazer git push quando quiseres.