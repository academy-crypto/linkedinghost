# Architecture Map — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura direta do código (nenhuma dependência de relatórios anteriores).

## 1. Visão geral

Aplicação **desktop Tauri 2.x + React/TypeScript** (ghostwriter para LinkedIn),
monorepo pnpm com packages TypeScript puros e backend cloud **Supabase**
(Postgres + Auth + Vault + Edge Functions). Não existe servidor HTTP próprio:
o "backend" é (a) Supabase REST/PostgREST consumido pelo sync, (b) duas Edge
Functions, (c) regras RLS no Postgres. A UI só mostra dados com sessão (RF-01).

```
┌─────────────────────────────────────────────────────────────────┐
│  Desktop (Tauri 2 + React + Vite)                                │
│  apps/desktop/src                                               │
│  ┌────────────┐  ┌────────────┐  ┌──────────────┐  ┌─────────┐  │
│  │ LoginPage  │→ │ App.tsx    │→ │ Pages        │  │ UI comp │  │
│  │ authService│  │ (RF-01)    │  │ (8 ecrãs)    │  └─────────┘  │
│  └────────────┘  └────────────┘  └──────────────┘               │
│  lib/: store.ts (MemoryStore) · syncService · generateAi ·      │
│        publishService · maturityCoach · appState (Zustand)      │
└───────────┬──────────────────────────────┬──────────────────────┘
            │ supabase-js (anon key + JWT) │ Tauri IPC (greet)
            ▼                              ▼
┌──────────────────────┐        ┌──────────────────────────┐
│  Supabase Cloud       │        │  Rust (src-tauri)        │
│  ├─ Auth (email/pass) │        │  lib.rs — só greet       │
│  ├─ Postgres + RLS    │        │  csp: null no tauri.conf │
│  ├─ Vault (secrets)   │        └──────────────────────────┘
│  └─ Edge Functions    │
│     ai-gateway        │        ┌──────────────────────────┐
│     linkedin-oauth    │        │  packages/ (TS puro)     │
└──────────────────────┘        │  domain · content-engine  │
                                │  ai-gateway · concierge   │
                                │  linkedin · local-store   │
                                │  sync                     │
                                └──────────────────────────┘
```

## 2. Componentes

### Frontend (apps/desktop/src)
- **Entrada:** `main.tsx` (React + TanStack Query) → `App.tsx` (shell + nav).
- **Estado:** Zustand (`lib/appState.ts`): `user`, `workspace`, `page`, `draft`.
- **Páginas:** Onboarding, Dashboard, Calendar, Stories, Contacts, Concierge,
  Settings, Progress.
- **lib/:** `authService` (Supabase Auth ou demo), `store.ts` (`MemoryStore`
  em memória — persistência real é SQLite cifrado no lado Rust, ainda não
  ligado), `syncService` (outbox → cloud), `generateAi` (AiGateway com
  MockProvider por omissão), `publishService` (demo sem token), `maturityCoach`
  (AI ou determinístico).

### Packages (TS puro, correm no cliente)
- `@ghost/domain` — entidades Zod + gate de validação + regras de escrita.
- `@ghost/content-engine` — auditoria de perfil e geração offline.
- `@ghost/ai-gateway` — `AiGateway` (quota antes do token, AiRun, prompts
  versionados); `providerFromEnv` lê `AI_PROVIDER_API_KEY` de `process.env`
  (server-side); sem `process` no browser → MockProvider.
- `@ghost/concierge` — pacote mensal (auditoria + calendário + rascunhos).
- `@ghost/linkedin` — cliente da API LinkedIn + OAuth PKCE (troca server-side).
- `@ghost/local-store` — SQLite local **cifrado AES-GCM** + outbox; keyfile de
  instalação de 32 bytes.
- `@ghost/sync` — `SyncEngine` outbox → `SupabaseGateway` (upsert idempotente
  com `onConflict: "id"`, token do utilizador para RLS).

### Backend
- **Supabase Postgres:** 12 migrações; todas as tabelas com `workspace_id` +
  RLS via `public.is_workspace_member(ws)` (security definer, search_path
  fixo) e trigger `content_gate_guard` (RF-03).
- **Edge Function `ai-gateway`:** exige Bearer JWT (401), membro do workspace
  (403), quota antes do 1.º token (429), idempotência por `idempotency_key`,
  chave do provedor só server-side (env ou Vault).
- **Edge Function `linkedin-oauth-callback`:** valida `state` persistido
  (CSRF), troca código por token com PKCE server-side, guarda token no Vault,
  só `token_ref` na tabela.
- **Auth:** Supabase Auth (email/password) quando `VITE_SUPABASE_URL` definido;
  senão modo demo local (qualquer email/password, `DEMO_USER_ID` fixo).

## 3. Fluxo de autenticação

1. `LoginPage` → `authService.signIn(email, password)`.
2. Com cloud: `createClient(url, anonKey).auth.signInWithPassword(...)` →
   `SessionUser { id, email, accessToken }` guardado em Zustand (memória).
3. `App.tsx`: sem `user` → só `LoginPage` (RF-01).
4. Sync: `runSync(store, user)` → `SupabaseGateway` com
   `Authorization: Bearer <accessToken>` → RLS por utilizador.
5. Sem cloud: demo — qualquer email/password → sessão local
   `00000000-0000-4000-8000-000000000001`; nada sai do dispositivo.

## 4. Fluxo de autorização

- **Nível 1 (UI):** `App.tsx` só renderiza com `user` (RF-01) — controlo de
  interface, não de segurança.
- **Nível 2 (RLS):** todas as operações de dados via Supabase passam por
  `is_workspace_member(workspace_id)` — isolamento por workspace.
- **Nível 3 (Edge Functions):** `ai-gateway` verifica JWT + membership antes de
  qualquer token; `linkedin-oauth-callback` valida `state` persistido.
- **Nível 4 (domínio):** gate `runGate`/trigger `content_gate_guard` — nenhum
  ContentItem sai de `draft` sem gate aprovado (RF-03); `createPost` exige
  `confirmed: true` (RF-05).

## 5. Fluxo de dados sensíveis

- Histórias, rascunhos, contactos, voz, keywords: local (SQLite cifrado —
  local-store, ainda não ligado à UI) → outbox → Supabase via sync com JWT.
- Prompt de IA (ai-gateway Edge Function): recebe `variables` do cliente
  (topic, story, keywords, redaction) e envia para o provedor externo com a
  chave server-side; regista `ai_runs` (tokens) e aplica quota.
- Token LinkedIn: guardado cifrado no Supabase Vault; a app só vê `token_ref`.
- `.env` (raiz): `VITE_SUPABASE_URL`/`ANON_KEY`/`PUBLISHABLE_KEY` (públicas por
  design) + `AI_PROVIDER_API_KEY` (truncada, sem valor real).

## 6. Integrações externas

| Serviço | Uso | Segredo | Onde vive o segredo |
|---|---|---|---|
| Supabase | Auth, BD, RLS, Vault, Edge | anon key (pública) | bundle (by design) |
| Groq/OpenAI | geração de conteúdo | `AI_PROVIDER_API_KEY` | env/Vault server-side |
| LinkedIn API | publicação | Client Secret + token OAuth | secrets do projeto + Vault |
| GitHub Actions | CI (typecheck/lint/test/build/db/tauri) | `GITHUB_TOKEN` auto | CI |

## 7. Limites de confiança

1. **Navegador/WebView** — código não confiável do ponto de vista do servidor;
   nunca contém chaves privadas (verificado: bundle sem `gsk_`/`WPL_AP1`).
2. **Supabase Auth** — emissor de identidade; tokens JWTs.
3. **Postgres + RLS** — fronteira de autorização de dados; RLS é a garantia
   principal de isolamento entre contas.
4. **Edge Functions** — código server-side com acesso ao Vault e ao
   `service_role`; superfície crítica.
5. **Provedor de LLM externo** — recebe o prompt (dados do utilizador);
   confiança de que não retém/usa indevidamente.
6. **LinkedIn** — API autorizada (ADR-004), sem scraping.

## 8. Pontos onde dados atravessam o navegador

- `LoginPage` (credenciais → Supabase Auth).
- `syncService` (payloads do outbox → Supabase REST, JWT em header).
- `generateAi`/`maturityCoach` (apenas MockProvider no desktop; Edge Function
  `ai-gateway` é o caminho com provedor real).
- `publishService` (demo: sem token real; o caminho real exige OAuth
  server-side).
- Nenhum dado sensível em URLs ou parâmetros de query observado.

## 9. Pontos onde agentes de IA executam ações

- **Produto:** o "agente" de IA do produto é o `ai-gateway` — gera **texto**
  apenas; não tem tool-calling nem mutação direta de dados. As mutações são
  feitas pela UI/sync com RLS. Não existe `activity_log`/tool-calling.
- **Agente de codificação (este loop):** executa comandos no workspace
  (leitura/escrita de ficheiros, pnpm test/typecheck), com política de sandbox
  do harness (workspace-write; aprovação para alargar). Ver
  `ai-agent-risk.md` e `sandbox-audit.md`.

## 10. Observações de segurança relevantes

- `tauri.conf.json`: `security.csp = null` — sem Content-Security-Policy no
  WebView (risco baixo para app local, mas recomendável CSP).
- Capacidades Tauri mínimas (`core:default`, `log:default`) — boa superfície.
- `MemoryStore` no desktop (dados em memória; persistência cifrada não ligada)
  — reduz risco de dados em repouso hoje, mas o contrato cifrado existe no
  local-store com testes (AES-GCM, keyfile 0o600).
- RLS com `security definer` fixa `search_path = public` — correto.
- Fallback `SUPABASE_SERVICE_ROLE_KEY ?? SUPABASE_ANON_KEY` no ai-gateway —
  degrada em vez de falhar (achado S-11 em secrets-audit.md).
- Testes de RLS existem (30 asserts em `rls.test.sql`, `plan(30)` bate certo)
  mas não são executáveis localmente (sem Docker/CLI Supabase); dependem do
  job `db-tests` da CI.

## 11. Ficheiros lidos (evidência)

apps/desktop/src/{App,LoginPage,main,OnboardingPage,DashboardPage,CalendarPage,
StoriesPage,ContactsPage,ConciergePage,SettingsPage,ProgressPage}.tsx,
lib/{appState,authService,store,syncService,generateAi,publishService,
maturityCoach,draftValidation}.ts, src-tauri/{lib.rs,main.rs,tauri.conf.json,
capabilities/default.json}, packages/{domain,content-engine,ai-gateway,concierge,
linkedin,local-store,sync}/src e /test, supabase/migrations/*.sql (12),
supabase/functions/{ai-gateway,linkedin-oauth-callback}/index.ts,
supabase/{config.toml,seed.sql}, supabase/tests/database/rls.test.sql,
.github/workflows/ci.yml, .githooks/*, .gitignore, .env, README.md, SECURITY.md,
docs/{threat-model,supabase-setup,progress-log,handoff-auditoria-2026-08-29}.md,
apps/desktop/dist/assets/index-*.js (bundle).
