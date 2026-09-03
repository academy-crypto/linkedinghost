# Investigação: Fluxo de Login, Onboarding e SSI

**Data:** 2026-08-31  
**Origem:** Investigação sobre código-fonte (`apps/desktop/src/`, `packages/`, `supabase/migrations/`) e documentação (`docs/`).  
**Resumo:** O onboarding é re-pedido em cada login porque o estado da workspace (conta) e do utilizador não são persistidos entre sessões — o MemoryStore (em memória) é recriado de raiz em cada arranque da app, e não há restauro de sessão Supabase nem carregamento da workspace a partir da cloud. O SSI é um campo opcional de 0-100, armazenado apenas em memória (MemoryStore.maturityPrefs), nunca persistido no SQLite local, e apenas editável no Onboarding (1.ª vez) e no Progresso (com recalculo manual), faltando nas Definições conforme apontado pela auditoria (S1).

---

## 1. Fluxo de login

### 1.1. Arranque da app

O ponto de entrada é `main.tsx` (apenas 25 linhas): monta `<App />` dentro de `<QueryClientProvider>`. **Não há qualquer restauro de sessão** — nem `getSession()` do Supabase, nem `onAuthStateChange`, nem leitura de `localStorage` para o user. `main.tsx` não tem nenhuma linha de restauro.

### 1.2. Roteamento condicional (`App.tsx`)

A `App.tsx` decide o que renderizar com duas condições encadeadas:

```
if (!user)     → LoginPage
if (!workspace) → OnboardingPage (sem sidebar)
else           → Shell com Sidebar + página ativa (page)
```

( `App.tsx:70-85` )

### 1.3. Estado global (`appState.ts`)

O estado é criado com `zustand` e inicializado com valores nulos:

```ts
store: createAppStore(),  // → new MemoryStore() (store.ts:930-931)
workspace: null,           // appState.ts:52
user: null,                // appState.ts:57
page: "onboarding",        // appState.ts:55
```

Apenas o tema (`ghost.theme`) é persistido em `localStorage` (`appState.ts:37-48,63-69`). O `user` e o `workspace` **não são persistidos nem restaurados**.

### 1.4. `LoginPage.tsx` — submissão

1. O utilizador preenche email + password e clica "Entrar".
2. `handleSubmit` (linha 22-33) chama `signIn(email, password)`.
3. Se `result.user` existir, chama `setUser(result.user)` (linha 30).
4. O botão "Solicitar convite" (`handleSignUp`, linha 35-50) só aparece se `hasSupabaseConfig()` for true (linha 150).

### 1.5. `authService.ts` — signIn

- `hasSupabaseConfig()` (linha 29-31): true se `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` estiverem definidos. O `.env` atual tem ambas as variáveis, logo o modo cloud está ativo.
- `signIn` (linha 43-75):
  - Se `supabaseConfig()` existe: cria cliente Supabase, chama `client.auth.signInWithPassword()` (linha 64). Devolve `SessionUser` com `id`, `email`, `accessToken` (linha 72).
  - Se não: verifica `VITE_DEMO_MODE === "true"` (linha 34-36). Se ativo, devolve um user demo com `id` fixo `00000000-0000-4000-8000-000000000001` (linha 16) e `demo: true` (linha 58). Se não, recusa login (linha 52-55).
- `signUp` (linha 81-108): só funciona com cloud; `signUp` no Supabase; se já existir, retorna `"already_registered"` (linha 97).

### 1.6. Pós-login — o que acontece (e o que NÃO acontece)

Após `setUser(result.user)`:
- O `user` fica preenchido, mas `workspace` continua `null`.
- `App.tsx` (linha 79-85) renderiza `OnboardingPage`.
- **Nada carrega a workspace da cloud** (não há `getWorkspace` chamado no login, nem `getSession` no arranque, nem leitura de `workspace_members` para saber que workspaces o utilizador já tem).
- **Nada restaura a sessão Supabase** no arranque (sem `onAuthStateChange`, sem `getSession` em lugar nenhum).

### 1.7. Store (`store.ts`)

`createAppStore()` → `new MemoryStore()` (linha 930-931). O `MemoryStore` (linha 195-920) é uma implementação em memória, com `Map`s privados:

```ts
private workspaces = new Map<string, Workspace>();    // store.ts:196
private maturityPrefs = new Map<string, { ... }>();  // store.ts:213
// ...etc
```

**Comentário explícito na linha 190-194:**

> "MemoryStore — implementação em memória para o browser (dev + E2E). Reusa as regras puras do domínio e do content-engine (gate, auditoria, geração). NÃO persiste entre recarregamentos: a persistência real (SQLite cifrado) é feita pelo lado Rust/Tauri com o schema do @ghost/local-store, via comandos IPC (a implementar quando houver Rust na build)."

O Rust/Tauri **não está implementado** — `src-tauri/src/lib.rs` só tem um comando `greet` (`src-tauri/src/lib.rs:14`). A IPC de persistência do `@ghost/local-store` é "a implementar" (store.ts:38-39). Ou seja, a app corre sempre com `MemoryStore`.

---

## 2. Porque o onboarding volta a pedir dados em cada login

### 2.1. Factos (código)

| O quê | Ficheiro:Linha | Evidência |
|-------|---------------|-----------|
| workspace inicializado a null | `appState.ts:52` | `workspace: null` |
| user inicializado a null | `appState.ts:57` | `user: null` |
| Única forma de workspace ser preenchido | `OnboardingPage.tsx:48` | `appState.setWorkspace(ws)` |
| `getWorkspace(id)` existe mas nunca é chamado pela UI | `store.ts:44,286` | Definição + implementação, mas **nenhuma chamada** em `*.tsx` ou `*.ts` (confirmado por grep) |
| `onboarding.markDone()` só altera state zustand em memória | `stores/onboarding.ts:101` | `markDone: () => set({ step: "done" })` — sem persistência |
| `MemoryStore` NÃO persiste entre recarregamentos | `store.ts:190-194` | Comentário explícito |
| `main.tsx` não tem getSession/onAuthStateChange | `main.tsx:1-25` | Apenas monta `<App />` — zero linhas de restauro |
| Nenhum listener Supabase auth no código | grep | `onAuthStateChange` e `getSession` — zero ocorrências |
| `syncService.ts` só faz push (outbox → cloud), nunca pull | `syncService.ts:38-57` | `SyncEngine.runOnce` — só entradas pendentes para a cloud; não lê workspaces da cloud |
| `createWorkspace` no MemoryStore NÃO enfileira outbox | `store.ts:245-284` | Sem `this.outbox.push(...)` — workspace nunca chega ao Supabase |

### 2.2. Interpretação (portanto...)

**Causa raiz:** O onboarding é re-pedido em cada login porque **não há qualquer mecanismo de persistência e restauro do workspace entre sessões**. O ciclo é:

1. **App arranca** → `MemoryStore` vazio, `user = null`, `workspace = null` → `LoginPage`.
2. **Login** → `user` preenchido, `workspace` continua `null` → `OnboardingPage`.
3. **Onboarding** → `store.createWorkspace()` cria workspace no `MemoryStore` (Map em RAM), `setWorkspace(ws)` → `App.tsx` mostra o shell.
4. **Recarregar página / reiniciar app** → `MemoryStore` destruído, `user = null`, `workspace = null` → volta ao passo 1.

**Mesmo com Supabase cloud configurado**, o cenário é idêntico porque:
- Não há `getSession()` no arranque para restaurar o user.
- Mesmo que houvesse, não há código que carregue a workspace associada ao user (`getWorkspace` nunca é chamado, nem `workspace_members` é consultado).

**O Supabase Auth faz login (valida credenciais e devolve token)**, mas a app nunca usa esse token para restaurar o estado da sessão entre carregamentos de página. É como se cada refresh fosse um "primeiro login".

### 2.3. O que o PRD diz (vs realidade)

O PRD v2 (linha 38) define: **"Onboarding de sessão única: voz, uma regra de redação e uma história bastam para gerar o primeiro rascunho."** (PRD v2:38). A Jornada 1 (linha 49-53) descreve o onboarding como evento único da primeira sessão.

A intenção do PRD é que o onboarding aconteça **uma vez na vida da conta**. O código actual faz com que aconteça **em cada refresh/login**.

---

## 3. Fluxo do SSI

### 3.1. Onde é inserido

**1. OnboardingPage.tsx — passo "conta" (linha 194-204):**
Campo opcional `type="number"` com label "SSI autorreportado (0–100, opcional)".
Preenchimento → `onboarding.ssi` (zustand em memória).

**2. OnboardingPage.tsx — validação e persistência (linhas 27-34, 47):**
```ts
const ssiRaw = onboarding.ssi.trim();
if (ssiRaw !== "") {
  const n = Number(ssiRaw);
  if (Number.isNaN(n) || n < 0 || n > 100) { throw new Error(...); }
}
// ...
selfReportedSSI: onboarding.ssi.trim() === "" ? null : Number(onboarding.ssi),
```
Passado para `store.createWorkspace({ ... selfReportedSSI })`.

**3. ProgressPage.tsx — "Dados opcionais" (linhas 274-311):**
Campo `type="number"` + checkbox de auto-nomeação + botão "Recalcular".
Ao clicar "Recalcular": chama `store.computeMaturity(ws.id, { selfReportedSSI: ..., selfNominationSubmitted: ... })`.
Nota: No `useEffect` de entrada (linha 89), `recalc(null, false)` é chamado com `selfReportedSSI: null` — o que faz o `computeMaturity` usar o valor guardado nas prefs (`opts?.selfReportedSSI ?? prefs.selfReportedSSI`). Mas o campo `ssi` local (linha 52) é inicializado com `""`, e o utilizador vê o campo vazio mesmo que já tenha preenchido antes — porque o estado local `ssi` nunca é pré-preenchido com o valor guardado.

**4. NÃO está nas Definições (SettingsPage):**
Confirmado pelo achado S1 da auditoria (auditoria-relatorio.md:105, linha 105): "Sem definição de linkedinSsiRelevance nas definições — o SSI é pedido no onboarding mas não pode ser editado nas Definições."

### 3.2. Onde é armazenado

| Localização | Tipo | Persiste? | Evidência |
|-------------|------|-----------|-----------|
| `MemoryStore.maturityPrefs` | `Map<string, { selfReportedSSI, selfNominationSubmitted }>` | **Não** (memória volátil) | `store.ts:213,263-268,862-867,884` |
| `MaturitySnapshot.selfReportedSSI` | Campo no snapshot (domain) | Apenas se snapshot for criado | `maturity.ts:56` |
| Supabase `maturity_snapshots.self_reported_ssi` | Coluna na BD cloud | Sim, se snapshot for syncado | `20260109000000_maturity_snapshots.sql:20-21` |
| SQLite local (`@ghost/local-store`) | **Não existe** — sem tabela maturity_snapshots | ❌ | `schema.ts:1-264` — tabela ausente |
| `Contact.linkedinSsiRelevance` | Campo no Contact entity (PER-Contact, não do owner) | **Não** (nem SQLite nem Supabase, após migração Supabase ✅) | `contact.ts:49`; auditoria C2/LS1/LS3 |

### 3.3. O SSI é per-account ou per-workspace?

**Per-workspace** (conta). O `maturityPrefs` é keyed por `workspaceId` (`store.ts:213`). O `MaturitySnapshot.selfReportedSSI` também é por workspace. O `Contact.linkedinSsiRelevance` é per-contact (SSI do contacto, não do dono da conta).

### 3.4. O `parseSsi()` helper

`lib/ssi.ts:11` define `parseSsi(input: string): SsiParseResult` — validação pura de inteiro 0-100. Criado para as recomendações R20/R21 (plano-fase2-pendentes.md:54-55). **Mas não é usado por nenhuma UI** — o ProgressPage.tsx usa validação inline (linha 305) que aceita decimais (`Number.isNaN` não rejeita "1.5" porque `Number("1.5")` é válido). O achado P2 da auditoria (auditoria-relatorio.md:62) confirma: "SSI input não valida que é número inteiro — aceita '1.5'".

### 3.5. Editable after onboarding?

**Sim, mas só no ProgressPage** (linhas 274-311), com algumas limitações:
- O campo começa sempre vazio (não carrega o valor anterior).
- É preciso clicar "Recalcular" para que o valor seja passado ao `computeMaturity`.
- Não há botão "Guardar SSI" — o valor só é usado para o cálculo de maturidade, não é persistido como dado independente.
- O SSI não é editável nas Definições (SettingsPage) — achado S1 da auditoria.

---

## 4. Docs vs código

### 4.1. PRD v2 (ghost-profile-linkedin-prd-v2.md)

| O que diz | O que o código faz |
|-----------|-------------------|
| "Onboarding de sessão única" (linha 38) | Onboarding repete-se em cada login/refresh — não há persistência de conclusão |
| "RF-01: o sistema exige autenticação antes de mostrar qualquer dado" (linha 91) | ✅ Implementado (`App.tsx:70-76`) |
| "Jornada 1 — Primeira sessão" (linha 49-53) | A Jornada 1 executa-se sempre, não apenas na primeira sessão |

### 4.2. Roadmap maturidade spec v0.2 (roadmap-maturidade-spec-v0.2.md)

| O que diz | O que o código faz |
|-----------|-------------------|
| "selfReportedSSI: z.number().min(0).max(100).nullable()" (linha 107) | ✅ Tipo correcto no domain, mas persistência apenas em memória |
| "Revisão de segurança específica: selfReportedSSI é dado que o utilizador insere sobre si próprio" (linha 170-171) | ✅ Isolamento por workspace_id, mas sem persistência real |
| SSI é pedido logo no início (decisão v0.2) | ✅ OnboardingPage.tsx:194-204 |

### 4.3. Auditoria (auditoria-2026-08-31-relatorio.md)

| Achado | O que diz | Estado |
|--------|-----------|--------|
| S1 (linha 105) | "SSI é pedido no onboarding mas não pode ser editado nas Definições" | **Confirmado** — código actual não tem SSI nas Definições |
| P2 (linha 62) | "SSI input não valida que é número inteiro — aceita '1.5'" | **Confirmado** — ProgressPage.tsx:305 aceita decimais |
| C2 (linha 73) | "linkedinSsiRelevance não é persistido em lado nenhum" | **Confirmado** — campo fantasma no Contact entity |
| LS1 (linha 174) | "linkedinSsiRelevance não existe em nenhuma BD" | **Confirmado** — SQLite schema.ts sem a coluna |

### 4.4. Plano Fase 2 (plano-fase2-pendentes.md)

| Tarefa | O que diz | Estado |
|--------|-----------|--------|
| T1 (linha 33) | R14 — persistir `linkedinSsiRelevance` no SQLite | Pendente (migration Supabase ✅, SQLite ❌) |
| T2 (linha 34) | R20+R21 — SSI editável nas Definições + validação inteiro no Progresso | Parcial — `parseSsi()` criado (`ssi.ts:11`) mas não ligado à UI |

### 4.5. Frontend-modules.md (linha 25-31)

Descreve 3 passos de onboarding (nome/persona/tom, redação, histórias). **Omite o passo SSI** que já existe no código (OnboardingPage.tsx:194-204) — documentação desactualizada.

### 4.6. PRD-Motor-Ghost-Profile-v1.2.md (RF-3.3, linha 202-203)

Define "SSI com os 4 componentes (Establish Professional Brand, Find the Right People, Engage with Insights, Build Relationships)" como uma funcionalidade futura (Fase C). **Não implementado** — o código actual só tem um único `selfReportedSSI`.

---

## 5. Conclusão / Recomendação

### 5.1. Causa raiz do onboarding repetido

O onboarding é re-pedido em cada login porque **não existe qualquer persistência do estado de conclusão**. O `workspace` vive apenas no `MemoryStore` (RAM volátil), e o `user` não é restaurado de sessão Supabase. A app trata cada carregamento como um utilizador novo.

### 5.2. Correções mínimas

| # | Mudança | Tipo | Descrição |
|---|---------|------|-----------|
| 1 | **Restaurar sessão Supabase no arranque** | Código | Em `main.tsx` ou `App.tsx`, chamar `getSession()` do Supabase (ou `onAuthStateChange`) e, se houver sessão, fazer `setUser()`. Isto evita mostrar o LoginPage em cada refresh. |
| 2 | **Carregar workspace da cloud após login** | Código | Após login (ou restauro de sessão), consultar `workspace_members` para obter o workspace_id do utilizador actual e chamar `getWorkspace(id)` na store. Se encontrar, fazer `setWorkspace(ws)` — o onboarding só aparece se não houver workspace. |
| 3 | **Persistir workspace localmente (SQLite)** | Código | Implementar a IPC Tauri/Rust prometida (`store.ts:38-39`) ou, como alternativa imediata, persistir o workspace em `localStorage` usando `zustand/middleware persist` ou semelhante. |
| 4 | **Persistir SSI no SQLite local** | Código | Adicionar tabela `maturity_prefs` (ou coluna na `workspaces`) no `schema.ts` do `@ghost/local-store`, e implementar load/save no `MemoryStore` (ou `TauriStore`). |
| 5 | **Adicionar campo SSI nas Definições** | Código | Implementar R20 (plano-fase2-pendentes.md:54) — campo numérico 0-100 no SettingsPage, com persistência via `computeMaturity` ou método próprio. |
| 6 | **Usar `parseSsi()` no ProgressPage e OnboardingPage** | Código | Substituir validação inline por `parseSsi()` (ssi.ts:11) — já existe, só não está ligada. Resolve P2 e unifica validação. |
| 7 | **Carregar SSI pré-existente no campo do ProgressPage** | Código | No `useEffect` do ProgressPage, ler o valor de `selfReportedSSI` das prefs e pré-preenchê-lo no campo local, em vez de começar sempre vazio. |
| 8 | **Decidir se SSI de 4 componentes (RF-3.3) entra no roadmap** | Produto | O PRD-Motor v1.2 especifica SSI 4 componentes como Fase C. É uma decisão de produto se o onboarding deve pedir 4 números ou manter 1 único. |

### 5.3. Ordem de implementação sugerida

1. **Reforço de sessão** (itens 1-2): restaurar sessão Supabase + carregar workspace da cloud. Isto resolve o problema principal — o onboarding deixa de aparecer em cada login para contas existentes.
2. **Persistência local** (itens 3-4): garantir que o workspace e o SSI sobrevivem a reinícios da app.
3. **UI contínua do SSI** (itens 5-7): campo SSI nas Definições + campo pré-preenchido no Progresso + usar `parseSsi()`.
4. **Decisão de produto** (item 8): 4 componentes do SSI.

### 5.4. Nota importante

As recomendações R20/R21 e o helper `parseSsi()` já existem no código — o que falta é a **ligação** deles à UI. O item 1 (restauro de sessão) é o mais crítico e o único que verdadeiramente resolve o problema do onboarding re-pedido em cada login.