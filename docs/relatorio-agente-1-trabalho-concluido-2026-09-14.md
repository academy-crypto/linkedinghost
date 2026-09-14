# Relatório de Handoff — Agente 1 → Agente 2
**Data:** 2026-09-14
**Branch:** `master`
**Último commit:** `bec2112` (pushed para `origin/master`)
**Estado:** ✅ 187/187 testes verdes · 0 erros TypeScript · push efectuado

---

> [!IMPORTANT]
> Este documento descreve o trabalho **já concluído e commitado** pelo Agente 1.
> Não toques nos ficheiros listados abaixo sem ler este relatório primeiro.

---

## 1. Contexto — O que estava partido

| ID | Classe | Descrição curta |
|---|---|---|
| MOCK-01 | Dados fictícios | Dashboard e Sidebar com valores hardcoded |
| LEAK-01 | Vazamento cross-user | Estado do onboarding persistia entre contas |
| RELOAD-01 | Purga no logout | Onboarding e workspace não limpos em logout |
| FIXTURE-01 | Estáticos noutras páginas | Analytics, Concierge, Settings com valores inventados |

---

## 2. Commits realizados

```
8d02720  fix(FIXTURE-01): números inventados em analytics, concierge e settings passam a indisponível honesto
b205a05  fix(LEAK-01/MOCK-01): isolamento cross-user no onboarding, eliminar mocks Dashboard/Sidebar, purga onboarding em logout e troca de conta
d6ec7d4  fix(types): corrigir vitest/globals no tsconfig para Vitest 3.x
bec2112  fix(types): adicionar vitest ao types do tsconfig para resolver import from vitest no LSP
```

---

## 3. Ficheiros modificados — NÃO TOQUES sem necessidade real

### apps/desktop/src/components/Sidebar.tsx
- Removido badge estático `"SSI 82"` do array `NAV`
- Prop `ssi?: number | null` — badge só aparece se `ssi != null`
- **Invariante:** Badge SSI vem de `maturityPrefs.selfReportedSSI` via `App.tsx`. Nunca hardcoded.

### apps/desktop/src/DashboardPage.tsx
- Tokens: lê `aiQuotaUsedTokens`/`aiQuotaMonthlyTokens` reais; badge `"Groq AI Gateway"`
- Engajamento: calcula de `engagements` reais; vazio → `"0.0%"` + `"Sem dados ainda"`
- Publicados: removido fallback `|| 5`; segmentos diários mapeiam `publishedAt` reais
- Auditoria: removido `?? 88`; score `null` exibe `"—"` e despoleta `auditProfile()`
- **Invariante:** Nenhum valor pode ser literal. Tudo vem de `workspace.*`, `engagements`, `posts` ou `auditProfile()`.

### apps/desktop/src/stores/onboarding.ts
- `userScopedStorage` com chave `ghost.onboarding.v1:{uid}` (LEAK-01)
- `markDone()` e `resetOnboarding()` limpam a chave do uid activo
- `inMemoryStorage` como fallback Node/SSR; `setOnboardingStorageAdapter()` para testes
- **Invariante (LEAK-01):** A chave de persistência inclui SEMPRE o uid. Nunca chave fixa.

### apps/desktop/src/App.tsx
- SSI carregado via `store.getMaturityPrefs(workspace.id)` com `useEffect` + cleanup
- `resetOnboarding()` chamado em: SIGNED_OUT, troca de conta, handleSignOut manual
- **Invariante (RELOAD-01):** Qualquer logout DEVE chamar `resetOnboarding()` + `purgeOnLogout()` + `setWorkspace(null)` por essa ordem.

### apps/desktop/src/LoginPage.tsx
- `afterAuth` (demo) chama `bindUser + setWorkspace(null) + resetOnboarding()` antes de hidratar
- Path Supabase real delega ao `subscribeAuth` no AppShell — sem corrida assíncrona
- **Invariante:** Não duplicar lógica de hidratação entre `LoginPage` e `App.tsx`.

### apps/desktop/src/AnalyticsPage.tsx
- Métricas exibem `"—"` / `"Indisponível"` quando sem dados reais (FIXTURE-01)

### apps/desktop/src/ConciergePage.tsx
- Contadores e progresso exibem estado real do store (FIXTURE-01)

### apps/desktop/src/SettingsPage.tsx
- Campos de quota, plano e IA exibem valores reais do workspace (FIXTURE-01)

### apps/desktop/src/stores/onboarding.test.ts
- Testes LEAK-01 e resetOnboarding com `mockStorage` injectado via `setOnboardingStorageAdapter`
- **Invariante:** Nunca usar `localStorage` directamente nos testes — ambiente é `node`.

### apps/desktop/tsconfig.json
- Removido `"vitest/globals"` de `types` (não existe como index.d.ts no Vitest 3.x)
- Adicionado `"vitest"` (pacote raiz) para o LSP resolver imports `from "vitest"`

### apps/desktop/src/vitest.d.ts *(novo)*
- `/// <reference types="vitest/globals" />` — injeta globais `vi`, `describe`, `it`, `expect`

---

## 4. Verificação

| Check | Resultado |
|---|---|
| `tsc --noEmit` (todos os packages) | ✅ 0 erros |
| Vitest `apps/desktop` | ✅ 187/187 verdes |
| Pre-commit hook | ✅ OK em todos os commits |
| `git push origin master` | ✅ `0b55d46..bec2112` |

---

## 5. Trabalho pendente para o Agente 2

- **Testes E2E** (`apps/desktop/e2e/`) — specs actualizados mas não executados contra browser real
- **`OnboardingPage.tsx`** — UI não alterada; verificar ligação visual dos campos ao store `ssi` e `preloadFromWorkspace`
- **`workspaceStorage.ts`** — usa chave fixa `ghost.workspace` sem uid (LEAK-01 residual potencial)
- **`LeadsPage.tsx`**, **`ContentPage.tsx`** — não auditadas para mocks
- **Testes de integração** do `subscribeAuth` com dois utilizadores Supabase reais

---

## 6. Regras de ouro

1. **Nunca hardcodes valores** em Dashboard, Sidebar, Analytics, Concierge ou Settings
2. **Nunca chave fixa** no Zustand `persist` sem sufixo `:${uid}`
3. **Nunca dupliques** hidratação de workspace entre `LoginPage` e `App.tsx`
4. Se adicionares campo ao onboarding store, adiciona `removeItem` em `markDone()` e `resetOnboarding()`
5. Testes de onboarding: usa sempre `setOnboardingStorageAdapter(mockStorage)`, nunca `localStorage` directo
