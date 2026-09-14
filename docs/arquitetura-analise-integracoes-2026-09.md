# Análise de Arquitetura — Comunicação Backend↔Frontend, Integração LinkedIn↔Ghost e Conectividade de Módulos

> **Revisão somente-leitura** (nenhum código foi modificado). Verificações de repositório/histórico Git ignoradas a pedido (repositório clonado).
> **Data da análise:** 2026-09 (substitui/atualiza a análise anterior `docs/analise-comunicacao-front-back-modulos.md`, cujo estado já estava desatualizado — ver §8).
> **Método:** leitura direta de código (file:line como evidência) + **sondagem ao vivo do backend deployed** (pedidos HTTP só-leitura, sem segredos expostos — ver §9).
> **Escopo:** `apps/desktop` (frontend React 18 + Zustand + Vite, empacotável Tauri 2 e web/Vercel), `supabase/` (backend: Postgres + RLS + Auth + Vault + 4 Edge Functions Deno), `packages/*` (8 libs de domínio partilhadas).

---

## 1. Veredito executivo

| Pergunta | Resposta | Confiança |
|---|---|---|
| **O backend está efetivamente a comunicar com o frontend?** | **Sim — real e deployed.** 5 canais ativos: Supabase Auth (email + `linkedin_oidc`), **pull** cloud→front (`hydrateFromCloud`, 7 tabelas), **push** front→cloud (outbox→`SupabaseGateway`, 9 entidades, auto-sync debounced 2 s + ciclo 60 s), Edge Functions `ai-gateway` / `linkedin-publish` / `linkedin-oauth-callback` (confirmadas **deployed e operacionais** por sondagem ao vivo). | Alta (código + prova de runtime) |
| **Os dados consumidos pelo frontend vêm do servidor?** | **Em regra, sim** — no arranque/login a cloud é fonte de verdade (`hydrateFromCloud`), e as mutações são empurradas para a cloud. **Exceções honestas:** 9 entidades ficam **apenas locais e voláteis** (billing, créditos, media, engajamentos, docs de referência, membros, ai_runs locais, ligações de integração escritas localmente, keyword profiles não re-lidos) e o `MemoryStore` não persiste em F5 — ver §3.5 e Achados F3–F6. | Alta |
| **O login LinkedIn via OAuth 2.0 na plataforma Ghost funciona?** | **Sim, dois fluxos distintos e reais:** (A) **Login** — `signInWithOAuth("linkedin_oidc")` via Supabase Auth, provider **confirmado ativo** na sonda ao vivo (`linkedin_oidc: true`); (B) **Conexão para publicar** — OAuth 2.0 Authorization Code **+ PKCE (S256)** com `state` persistido, troca de código **server-side**, token cifrado no **Vault**, refresh automático. Mapeamento de perfil (sub/nome/foto/email) implementado. | Alta (fluxo B validado de ponta a ponta no código; troca de token real não exercida ao vivo por exigir browser) |
| **Como se conectam os módulos?** | Grafo em §5. Destaques: frontend consome 7 dos 8 packages; `@ghost/linkedin` e `@ghost/ai-gateway` são **publicados via JSR e importados pelas Edge Functions** (contrato único); **`packages/local-store` está órfão** (SQLite cifrado `node:sqlite` não é importado por ninguém no runtime; Tauri só expõe `greet`). | Alta |

**Riscos novos detetados nesta análise** (não existiam/desconhecidos na análise anterior): **F1 — `ai_runs.operation` CHECK não incluía `generate_headline|about|hashtags` → os 3 geradores "The Architect" falhavam sempre no registo (500), caím em determinístico e queimavam tokens do provedor sem contabilizar quota** (HIGH — ✅ resolvido via WP-01, 13/09); **F2 — Edge Function `notify` não estava deployed (404 ao vivo)** (MEDIUM — ✅ redeployada v5, Brevo primário + Resend fallback, provados em produção); **F5 — `listWorkspaceMembers` fabricava 3 membros fake no AdminPage** (MEDIUM — ✅ removidos). Lista completa em §6; estado de resolução em §12.

---

## 2. Mapa do sistema

### 2.1 Grafo de dependências (declarado + real)

```mermaid
graph TD
  subgraph CLIENTE ["apps/desktop — browser/webview (React + Zustand)"]
    PAGES["Páginas *Page.tsx (15)"] --> APPSTATE["lib/appState.ts<br/>(zustand + localStorage<br/>ghost.session / ghost.workspace)"]
    PAGES --> STORE["lib/store.ts — MemoryStore<br/>(Map em memória + outbox)"]
    PAGES --> GENAI["lib/generateAi.ts / generateArchitect.ts"]
    PAGES --> COACH["lib/maturityCoach.ts"]
    PAGES --> SETTINGS["lib/linkedinConnect.ts"]
    PAGES --> PUBSVC["lib/publishService.ts"]
    PAGES --> NOTIF["lib/notifications.ts"]
    PAGES --> AUTHSVC["lib/authService.ts"]
    SYNC["lib/syncService.ts"] --> ENGINE["@ghost/sync<br/>SyncEngine + SupabaseGateway"]
    STORE -->|enqueue outbox| SYNC
    GENAI --> BRIDGE["lib/aiBridge.ts"]
    COACH --> BRIDGE
  end

  subgraph PACKAGES ["packages/* (workspace + JSR)"]
    DOMAIN["@ghost/domain<br/>entidades, gate, maturidade, personas"]
    CE["@ghost/content-engine<br/>geração determinística + gate"]
    AIGW["@ghost/ai-gateway<br/>prompts, schemas zod, providers"]
    AN["@ghost/analytics"]
    CONC["@ghost/concierge"]
    LI["@ghost/linkedin<br/>OAuth PKCE + cliente rest/posts"]
    LS["@ghost/local-store<br/>SQLite cifrado (node:sqlite)"]:::orphan
  end

  subgraph BACKEND ["supabase/ — projeto grpxjyubijnueirmoinp (deployed)"]
    AUTH[("Supabase Auth<br/>email + linkedin_oidc ✅")]
    PG[("Postgres 22 tabelas<br/>RLS is_workspace_member")]
    VAULT[("Vault<br/>tokens/segredos")]
    EF1{{"Edge: ai-gateway ✅ deployed"}}
    EF2{{"Edge: linkedin-publish ✅ deployed"}}
    EF3{{"Edge: linkedin-oauth-callback ✅ deployed"}}
    EF4{{"Edge: notify ✅ v5 deployed<br/>Brevo primário + Resend fallback"}}
  end

  EXT_LI[("LinkedIn API<br/>oauth/v2/accessToken · rest/posts · v2/userinfo")]
  EXT_LLM[("LLM OpenAI-compat<br/>Groq / OpenAI")]
  EXT_RS[("Resend API")]

  STORE --> DOMAIN
  STORE --> CE
  STORE --> AN
  GENAI --> CE
  GENAI --> DOMAIN
  PAGES --> CONC
  SETTINGS -->|import dinâmico| LI
  BRIDGE -->|zod schemas| AIGW
  AUTHSVC --> AUTH
  AUTHSVC -->|hydrateFromCloud SELECT ×7| PG
  ENGINE -->|upsert/delete com JWT| PG
  BRIDGE -->|POST + JWT sessão| EF1
  PUBSVC -->|POST + JWT sessão| EF2
  NOTIF -->|POST + JWT sessão| EF4
  SETTINGS -->|INSERT/UPDATE state+verifier| PG
  EF1 -->|buildMessages importado de| AIGW
  EF1 -->|chama| EXT_LLM
  EF1 -->|lê/escreve quota+ai_runs| PG
  EF2 -->|createPost/getMe importados de| LI
  EF2 -->|lê token| VAULT
  EF2 -->|POST rest/posts| EXT_LI
  EF3 -->|troca code+PKCE| EXT_LI
  EF3 -->|vault_upsert_secret| VAULT
  EF3 -->|status=connected| PG
  EF4 -->|Brevo primário; Resend fallback| EXT_RS
  LS -.->|sem consumidores no runtime| X[ ]:::orphan

  classDef orphan stroke-dasharray: 5 5,color:#b45309
```

**Legenda de estado:** ✅ = confirmado deployed/ativo por sondagem ao vivo (§9); ❌ = confirmado ausente; tracejado = órfão/não ligado.

### 2.2 Papel de cada módulo

| Módulo | Papel | Depende de | Consumido por | Estado runtime |
|---|---|---|---|---|
| `apps/desktop` | Frontend (SPA React; Tauri desktop + web Vercel) | 7 packages `@ghost/*` + `@supabase/supabase-js` | — | **Ativo** |
| `@ghost/domain` | Entidades zod, gate RF-03 (11 checks), maturidade, personas, billing plans, approachGuard | zod | todos os packages + front + (indireto) EFs | Ativo |
| `@ghost/content-engine` | Geração **determinística** offline-first (4 frameworks, 3 variações, gate integrado), auditoria, calendário | domain | front (fallback de IA), concierge | Ativo |
| `@ghost/ai-gateway` | Prompts versionados (`buildMessages`), schemas zod do contrato bridge, `AiGateway`+providers, quota/rate-limit locais | domain | front (schemas), **Edge `ai-gateway` via `jsr:@ghost/ai-gateway`** (`index.ts:23`) | Ativo (duplo uso) |
| `@ghost/analytics` | Agregações determinísticas de dados locais (ADR-004, offline) | domain(tipos) | front (`store.ts:37`, AnalyticsPage) | Ativo |
| `@ghost/concierge` | Pacote mensal determinístico (audit+calendário+rascunhos+gate) | domain, content-engine | front (ConciergePage) | Ativo |
| `@ghost/linkedin` | OAuth PKCE (`generatePkcePair`, `buildAuthorizeUrl`), cliente `rest/posts`/`v2/userinfo`, `normalizeAuthorUrn`, `TokenExpiredError` | — | front `linkedinConnect.ts:37` (import dinâmico), **Edge `linkedin-publish` via `jsr:@ghost/linkedin`** (`index.ts:21`) | Ativo (duplo uso) |
| `@ghost/sync` | `SyncEngine` (outbox→cloud, upsert idempotente por `id`), `SupabaseGateway` (JWT do utilizador → RLS), mapa 17 entidades→tabelas | `@supabase/supabase-js` | front `syncService.ts:1` | Ativo |
| `@ghost/local-store` | SQLite cifrado (AES-256-GCM, PBKDF2 310k), 11 repositórios, outbox persistido | `node:sqlite` | **Ninguém** — não é dependência de `apps/desktop` (`package.json:22-28`), Tauri sem comandos (`src-tauri/src/lib.rs` = só `greet`) | **Órfão** |
| `supabase/functions` | 4 Edge Functions Deno | `jsr:@supabase/supabase-js@2`, `jsr:@ghost/ai-gateway`, `jsr:@ghost/linkedin` | front via HTTP | **4 deployed** ✅ (`notify` v5, Brevo+Resend) |
| `supabase/migrations` | 22 tabelas, RLS, trigger RF-03, RPCs Vault | — | EFs + PostgREST | Aplicadas no projeto (confirmado por sondadas REST/RLS §9) |

---

## 3. Backend ↔ Frontend — comunicação e proveniência de dados

### 3.1 Inventário de chamadas de rede do frontend (todos os sítios)

| # | Chamador (file:line) | Alvo | Método | Autenticação | Estado |
|---|---|---|---|---|---|
| 1 | `authService.ts:136` `signIn` | `supabase.auth.signInWithPassword` | Auth | anon key | ✅ Real |
| 2 | `authService.ts:183-201` `signInWithLinkedIn` | `supabase.auth.signInWithOAuth("linkedin_oidc")` (+fallback legacy `linkedin`) | Auth | anon key | ✅ Real (provider ativo §9) |
| 3 | `authService.ts:250` `signUp` | `supabase.auth.signUp` | Auth | anon key | ✅ Real |
| 4 | `authService.ts:224/286/299` | `getSession` / `onAuthStateChange` | Auth | sessão localStorage | ✅ Real |
| 5 | `authService.ts:317-331` `fetchWorkspaceFromCloud` | `workspace_members` → `workspaces` | SELECT | JWT sessão | ✅ Real |
| 6 | `authService.ts:389-397` `hydrateFromCloud` | **7 SELECTs paralelos**: `story_bank_items`, `content_items`, `calendar_entries`, `leads`, `maturity_snapshots`, `contacts`, `redaction_rules` (por `workspace_id`) | SELECT | JWT sessão | ✅ Real — **pull cloud→front existe** |
| 7 | `authService.ts:581-585` `refreshWorkspaceQuota` | `workspaces` (quota) | SELECT | JWT sessão | ✅ Real |
| 8 | `packages/sync/gateway.ts:40-48` (via `syncService.ts:38`) | `upsert(...on_conflict=id)` / `delete` nas tabelas do `map.ts` | REST PostgREST | **JWT do utilizador** (RLS por pessoa, nunca anon) | ✅ Real; `DemoGateway` só sem cloud ou sessão demo (`syncService.ts:9-17,34`) |
| 9 | `aiBridge.ts:74-81` | `POST /functions/v1/ai-gateway` | Edge | JWT sessão (header) | ✅ Real + deployed (§9); contrato zod partilhado (`bridgeSchema.ts`) |
| 10 | `publishService.ts:56-63` | `POST /functions/v1/linkedin-publish` | Edge | JWT sessão | ✅ Real + deployed (§9) |
| 11 | `notifications.ts:54-61` | `POST /functions/v1/notify` | Edge | JWT sessão | ⚠️ Código real, **função não deployed (404)** → degrada silenciosamente (F2) |
| 12 | `linkedinConnect.ts:92-132` | `integration_connections` (INSERT/UPDATE `oauth_state`+`code_verifier`, status `pending`) | REST | JWT sessão | ✅ Real |
| 13 | `store.ts:1252-1259` `getLinkedInConnection` | `integration_connections` (leitura ao vivo) | REST | JWT sessão | ✅ Real (fallback memória local a erro) |

**Gatilhos de sincronização (Fase 5):** `App.tsx:163-169` `startAutoSync` → reação a cada enqueue no outbox com debounce 2 s (`syncService.ts:62-95`) + verificação periódica 60 s (`syncService.ts:114-132`). Botão manual no Dashboard (`DashboardPage.tsx:84`). Ciclo de publicação agendada 60 s (`App.tsx:140-160` → `scheduler.ts:133`).

### 3.2 Sequência de arranque (bootstrap real)

```mermaid
sequenceDiagram
  participant U as Utilizador
  participant App as App.tsx
  participant Auth as authService.ts
  participant SB as Supabase (Auth+PostgREST)
  participant MS as MemoryStore (store.ts)

  U->>App: abre a app
  App->>Auth: handleOAuthCallback() (App.tsx:72)
  Auth->>SB: auth.getSession() — consome #access_token/?code= do redirect OIDC
  SB-->>Auth: sessão + user_metadata (nome/foto/sub LinkedIn)
  App->>Auth: fetchWorkspaceFromCloud(user) (App.tsx:77)
  Auth->>SB: SELECT workspace_members → workspaces
  App->>Auth: hydrateFromCloud(ws.id, store) (App.tsx:79)
  Auth->>SB: 7× SELECT por workspace_id (Promise.allSettled)
  SB-->>MS: cloud = fonte de verdade (mesmo ID → substitui local)
  App->>Auth: subscribeAuth(onAuthStateChange) (App.tsx:111)
  Note over App,MS: sessão+workspace persistidos em localStorage (appState.ts:42-43)<br/>restante do MemoryStore é volátil entre F5 — re-puxado da cloud no login
  App->>MS: startAutoSync (outbox→cloud, 2s debounce + 60s)
  App->>SB: runPublishCycle a cada 60s (scheduler→linkedin-publish)
```

### 3.3 Caminho de escrita (mutações do utilizador)

```
UI → MemoryStore.mutação (Map local, imediato)
   → outbox.enqueue(op, entidade, id, payload)      store.ts:312-326
   → SyncEngine.runOnce (auto-sync 2s/60s)           packages/sync/sync.ts:45-63
   → toDbRow camelCase→snake_case + tableFor         packages/sync/map.ts:6-24
   → SupabaseGateway.upsert(on_conflict=id) c/ JWT   packages/sync/gateway.ts:39-44
   → Postgres (RLS is_workspace_member valida)
```

**Entidades enfileiradas hoje (9):** `workspace` (store.ts:348,460), `story_bank_item` (486,506,518,533), `keyword_profile` (387,609), `redaction_rule` (560,582,588), `content_item` (635), `calendar_entry` (665,695), `contact` (731,743), `lead` (777,799,806), `maturity_snapshot` (1230).
**Não enfileiradas (locais/voláteis):** `story_suggestion`, `content_gate_result`, `ai_run` (via bridge o run é registado **pela Edge Function** — `ai-gateway/index.ts:201-213`; só o caminho local Mock não regista), `integration_connection` (escrita local; **leitura** é ao vivo do servidor — store.ts:1252), `subscription`, `billing_request`, `credit_transaction`, `media_item`, `post_engagement`, `audit_event`, `reference_document`.

### 3.4 Proveniência dos dados por página

| Página | Fonte primária | Origem última análise → agora |
|---|---|---|
| Login | **Servidor** (Supabase Auth) | igual |
| Onboarding | cria workspace local → **push cloud** via outbox (`ownerId` real `appState.user?.id`, OnboardingPage.tsx:170) | agora com dono real |
| Dashboard | `MemoryStore` **hidratado da cloud** + sync manual | ✅ pull existe agora |
| Calendar | hidratação cloud + push; seeds `demo-seed-*` **só quando `user.demo`** e com prefixo `[DEMO]` (CalendarPage.tsx:156-194) | corrigido (antes: seeds sempre) |
| Stories | hidratação cloud + push; rascunhos `source:"template_offline"` com `SourceBadge` honesto | ✅ |
| Contacts / Leads | hidratação cloud + push (contactos agora sincronizam — store.ts:731,743) | ✅ corrigido |
| Analytics | `computeWorkspaceAnalytics` sobre dados hidratados (determinístico por desenho, ADR-004) | ✅ |
| Architect | IA real via bridge c/ `accessToken` (4 chamadas: ArchitectPage.tsx:151-156,267,302,337) + fallback determinístico **rotulado** | ✅ corrigido — **mas ver F1** |
| Progress | `coachMaturityWithAI` via bridge (ProgressPage.tsx:138) + fallback determinístico | ✅ |
| Concierge | motor determinístico local (concierge/index.ts:63) | igual (por desenho) |
| Settings | `getLinkedInConnection` **lê o servidor ao vivo**; badge conectado = `status==='connected'` real (SettingsPage.tsx:259) | ✅ corrigido (antes: badge estático) |
| Billing / Admin / Media | **apenas local/volátil** (store.ts:834-1086; membros fabricados 928-965; créditos base 10 hardcoded 919-920) | ⚠️ ver F3/F5/F6 |
| Stories/Leads/etc. botões "Sincronizar LinkedIn" fabricados | **removidos** (grep: sem `Sincronizar` fake em AnalyticsPage/LeadsPage) | ✅ corrigido |

### 3.5 Veredito Q1

**A comunicação backend↔frontend é efetiva e o dados do frontend têm origem no servidor** no caminho principal (login → `fetchWorkspaceFromCloud` → `hydrateFromCloud` 7 tabelas → mutações → outbox → PostgREST com JWT → RLS). **Não há mocks de dados de negócio** nos caminhos cloud: o modo demo só existe com `VITE_DEMO_MODE=true` explícito (authService.ts:62-65, AA-02) e está rotulado (`user.demo`, `demo:true`, `[DEMO]`); o `DemoGateway`/`MockProvider` só atuam sem cloud. As exceções (billing, media, engajamentos, membros, docs de referência) são **locais voláteis**, não mocks disfarçados — mas perdem-se em F5 e não sincronizam (F3).

---

## 4. Integração LinkedIn ↔ Ghost (OAuth 2.0 + mapeamento de perfil)

### 4.1 Dois fluxos distintos — distinção essencial

| | **Fluxo A — LOGIN** ("Entrar com LinkedIn") | **Fluxo B — CONEXÃO** ("Conectar LinkedIn" p/ publicar) |
|---|---|---|
| Objetivo | Identidade do utilizador na plataforma Ghost | Token de API (`w_member_social`) para publicar |
| Implementação | Supabase Auth `signInWithOAuth` provider `linkedin_oidc` (OIDC, scopes `openid profile email w_member_social`) | OAuth 2.0 Auth Code **+ PKCE S256** próprio, callback na Edge Function |
| Onde começa | LoginPage.tsx:60-83 → authService.ts:150-211 | SettingsPage.tsx:284-320 → linkedinConnect.ts |
| Callback | `App.tsx` `handleOAuthCallback`/`subscribeAuth` (supabase-js consome `#access_token`/`?code=`) | `GET /functions/v1/linkedin-oauth-callback` (HTML + `postMessage` ao `window.opener`) |
| Resultado | Sessão Supabase + `SessionUser{name, avatarUrl, linkedinId=sub, provider:'linkedin'}` | `integration_connections.status='connected'` + token **no Vault** (nunca no cliente) |
| Estado | ✅ provider `linkedin_oidc` **ativo** no projeto (sonda §9); legacy `linkedin` desativado | ✅ 3 peças deployed (callback, publish); troca de token não exercida ao vivo (exige browser+consentimento) |

> O token do **Fluxo A não serve para publicar** (fica no Supabase Auth, não é materializado para o `linkedin-publish`); o **Fluxo B é o que habilita publicação** — desenhado corretamente e ligado à UI (a rutura "ninguém inicia o OAuth" da análise anterior foi corrigida).

### 4.2 Traço do Fluxo B — OAuth 2.0 Authorization Code + PKCE (evidência file:line)

```mermaid
sequenceDiagram
  participant UI as SettingsPage.tsx:284
  participant LC as linkedinConnect.ts
  participant LI as LinkedIn authorize
  participant EF as Edge linkedin-oauth-callback
  participant PG as integration_connections
  participant V as Vault

  UI->>LC: buildAuthorizeRedirect() (:289)
  LC->>LC: state=crypto.randomUUID() + PKCE S256 (linkedin/oauth.ts:25-29)
  LC->>PG: (via :92-132) INSERT/UPDATE status='pending', oauth_state, code_verifier (RLS do utilizador)
  LC-->>UI: url = linkedin.com/oauth/v2/authorization?...code_challenge_method=S256 (oauth.ts:32-43)
  UI->>LI: window.location.href (SettingsPage:315) · scopes w_member_social openid profile email (linkedinConnect.ts:53)
  LI-->>EF: GET ?code&state (redirect_uri = SUPABASE_URL/functions/v1/linkedin-oauth-callback, linkedinConnect.ts:45-47 ✅ bate com a função :25)
  EF->>PG: lookup por oauth_state (callback:71-75) — CSRF guard; rejeita se token_ref já existe (replay) (:77-80)
  EF->>LI: POST oauth/v2/accessToken grant_type=authorization_code + code_verifier (callback:83-94) — client_secret server-side (env→Vault :52-67)
  EF->>V: vault_upsert_secret linkedin_token_<wsId> (+ linkedin_refresh_token_<wsId> se devolvido) (:107-124)
  EF->>PG: status='connected', token_ref=secretId, expires_at, connected_at; limpa state/verifier (:126-137)
  EF-->>UI: HTML "LinkedIn Conectado!" + postMessage LINKEDIN_AUTH_SUCCESS (:145-188) · retorno p/ /settings?connected=linkedin → toast (SettingsPage:88-95)
```

**Passos de refresh e publicação:** `linkedin-publish` verifica `expires_at` (margem 5 min) → `tryRefreshToken` (grant_type=refresh_token, publish:158-238) → atualiza Vault+`integration_connections`; se refresh falhar marca `status='expired'` (publish:97-104) — **sem falso sucesso**.

### 4.3 Mapeamento de dados do perfil

| Fonte | Campo | → | Destino | Evidência |
|---|---|---|---|---|
| **Login OIDC** (`user_metadata`) | `full_name`/`name`/`given_name+family_name` | → | `SessionUser.name` | authService.ts:86-89 |
| | `avatar_url`/`picture` | → | `SessionUser.avatarUrl` | authService.ts:90 |
| | `sub` (ou `identities[linkedin*].identity_data.sub`) | → | `SessionUser.linkedinId` (`urn:li:person:<sub>`) | authService.ts:97-100 |
| | `email` | → | `SessionUser.email` | authService.ts:84 |
| | `app_metadata.provider` | → | `provider:'linkedin'` | authService.ts:92-95 |
| **Conexão (userinfo)** | `sub,name,email,picture` de `api.linkedin.com/v2/userinfo` (header `LinkedIn-Version: 202401`) | → | autor `urn:li:person:<sub>` na publicação | client.ts:59-83; publish:117-129 |
| **Conexão (token)** | `access_token/refresh_token/expires_in` | → | Vault `linkedin_token_<ws>` / `linkedin_refresh_token_<ws>` + `expires_at` | callback:101-137 |

> Nota: o callback **não** persiste nome/foto do perfil LinkedIn em tabela própria — a identidade mostrada na UI vem do **login** OIDC; a conexão só precisa do `sub` (resolvido on-the-fly via `/userinfo` no publish). `normalizeAuthorUrn` elimina a armadilha de prefixo duplicado `urn:li:person:` (client.ts:92-95, apanhado da análise anterior §6.4 — **corrigido**).

### 4.4 Publicação (usa o token do Fluxo B)

`PublishDialog` (confirmação explícita RF-05, PublishDialog.tsx:101-113) ou `scheduler` 60 s → `publishService.ts:56` (só JWT de sessão) → Edge `linkedin-publish`: JWT → `is_workspace_member` (publish:71) → ligação `connected`+`token_ref` (:75-83) → Vault (:108-114) → `createPost` do `@ghost/linkedin` (JSR) → `POST api.linkedin.com/rest/posts` `lifecycleState:PUBLISHED` → **só aceita `x-restli-id` real** (client.ts:143-144 — nunca fabrica sucesso). Demo: `scheduler.ts:111-114` recusa marcar `published` sem API real.

### 4.5 Veredito Q2

**Integração real, não mock.** Login LinkedIn (A) operacional (provider ativo). Conexão+token+refresh+publicação server-side (B) corretamente implementados e ligados à UI, com PKCE, CSRF por `state` persistido, token só no Vault e confirmação explícita. O que **não** existe (por desenho, coerente com PRD "Integração LinkedIn autorizada — P2/Fase seguinte"): métricas/SSI reais da API do LinkedIn (`post_engagements` é alimentado manualmente; `ssi.ts` é autorreportado) e o perfil LinkedIn não é copiado para uma tabela própria.

---

## 5. Conectividade dos módulos — fluxos end-to-end

### 5.1 Fluxo "gerar rascunho com IA" (Architect/Calendar)

```
ArchitectPage.tsx:151 generateDraftWithAI(..., user?.accessToken)
  → generateAi.ts:62-73 generateWithAiBridge → POST /functions/v1/ai-gateway (JWT)
    → EF ai-gateway: auth.getUser(token) (:86) → rate-limit (:92) → is_workspace_member (:118)
      → quota ANTES do 1.º token (:124-134) → idempotency (:136-148)
      → buildMessages (jsr:@ghost/ai-gateway prompts versionados) (:178)
      → provedor OpenAI-compat (Groq gsk_/OpenAI; env AI_PROVIDER_API_KEY→Vault) (:150-190)
      → INSERT ai_runs (:201) → UPDATE workspaces.ai_quota_used_tokens (service_role) (:221-228)
    ← { text, runId, promptVersion } validado por AiGatewayResponseSchema (aiBridge.ts:101)
  → runGate (domain, 11 checks) → content_item local + outbox → cloud
  → refreshWorkspaceQuota re-lê a quota do servidor (generateAi.ts:106)
  FALHOU (offline/quota/erro) → fallback EXPLÍCITO generateFirstDraft (determinístico),
    com source:"deterministic" + fallbackReason na UI (generateAi.ts:116-139)
```
⚠️ Para `generate_headline|about|hashtags` o passo `INSERT ai_runs` **viola o CHECK do DB** → 500 → fallback determinístico sempre; tokens do provedor consumidos sem registo/quota (**F1**).

### 5.2 Fluxo "publicar no LinkedIn"

```
PublishDialog/scheduler → publishService (JWT) → EF linkedin-publish
  → Vault token (+refresh se perto de expirar) → @ghost/linkedin createPost
  → api.linkedin.com/rest/posts → x-restli-id real → content_item 'published'
  → outbox → cloud → notify (❌ não deployed → console/noop; F2)
```

### 5.3 Contrato partilhado front↔servidor

- **IA:** zod `bridgeSchema.ts` usado pelos dois lados + teste de contrato `packages/ai-gateway/test/edge-function-contract.test.ts`. Prompts **correm no servidor** via `jsr:@ghost/ai-gateway` (a duplicação da análise anterior §7 foi eliminada).
- **Sync:** `map.ts` `ENTITY_TABLES` (17) ↔ 22 tabelas das migrações — **todas as tabelas alvo existem** (verificado migração a migração); o gap é de *cobertura de enqueue/hidratação*, não de schema.
- **Vault:** RPCs `get_vault_secret`/`vault_create_secret`/`vault_upsert_secret` `security definer`, `execute` só a `service_role` (security_hardening:66-68; vault_upsert_secret:28-29).

---

## 6. Achados e riscos (nenhum corrigido — revisão apenas)

| # | Severidade | Achado | Evidência |
|---|---|---|---|
| **F1** | **HIGH** | `ai_runs_operation_check` (última versão em `20260901000000_security_hardening.sql:31-40`) lista 11 operações; o domínio e os prompts têm 14 — faltam `generate_headline`, `generate_about`, `generate_hashtags` (`entities/ai.ts:17-19`, `prompts.ts:142-174`). Consequência: os 3 geradores do Architect **falham sempre** no INSERT do run (500 "falha ao registar a execução"), caem em determinístico e **consomem tokens do provedor sem contabilizar quota** (o update de quota vem depois do insert, `ai-gateway/index.ts:201-228`). | migração vs prompts vs UI (ArchitectPage.tsx:263,298,333) |
| **F2** | MEDIUM | Edge `notify` **não está deployed** (404 ao vivo, §9) → notificações de publicação nunca chegam por email; degradação silenciosa para console. | `notifications.ts:54` vs sonda |
| **F3** | MEDIUM | Entidades locais voláteis sem sync nem hidratação: `billing_request`, `credit_transaction`, `media_item`, `post_engagement`, `reference_document`, `subscription`, `story_suggestion`, `content_gate_result`, `audit_event`, `integration_connection` (escrita). Perdem-se em F5/troca de dispositivo. | store.ts:834-1086 (sem `enqueue`) |
| **F4** | LOW | `keyword_profiles` faz **push mas não pull**: `hydrateFromCloud` não o inclui; no login é recriado do preset da persona, ignorando edições feitas noutro dispositivo. | authService.ts:389-397 vs store.ts:387,609 |
| **F5** | MEDIUM | `listWorkspaceMembers` **fabrica 3 membros** ("Administrador do Workspace", "Gestor Editorial", "Redator Convidado", emails `@ghostprofile.ao`) quando vazio — o AdminPage apresenta-os como reais. | store.ts:928-965 |
| **F6** | LOW | `getCreditBalance` MemoryStore com base hardcoded `10` e `plan = ws.persona` "simplificado". | store.ts:912-921 |
| **F7** | LOW | `hydrateFromCloud` usa `select("*")` com `max_rows=1000` (config.toml:18) → workspace grande é truncado **sem aviso** na hidratação. | authService.ts:390-396 |
| **F8** | LOW | Fallback de `redirect_uri` sem `VITE_SUPABASE_URL` monta `${origin}/functions/v1/...` (host errado) — inofensivo (demo), mas enganador. | linkedinConnect.ts:45-47 |
| **F9** | INFO | Rate-limit `ai-gateway` é in-memory por instância Deno (reconhecido no código) — a quota de BD é a guarda real. | ai-gateway/index.ts:32-58 |
| **F10** | INFO | `packages/local-store` (SQLite cifrado, AES-256-GCM/PBKDF2-310k, outbox persistido) está **pronto mas órfão**: ninguém no runtime o importa; Tauri só tem `greet`. A persistência local "real" descrita em comentários (store.ts:243-244) não existe no browser. | package.json front, src-tauri/lib.rs |
| **F11** | INFO | `.env` local contém credenciais reais (URL projeto, anon key, client secret LinkedIn) — confirmar `.gitignore` (fora de escopo Git desta análise); `AI_PROVIDER_API_KEY` local está vazio (correto — vive no servidor). | leitura só de nomes/comprimentos |
| **F12** | INFO | Dois localStorage keys para workspace (`ghost.workspace` em appState.ts:43 vs `ghost_current_workspace` em store.ts:395,437) — redundância menor. | — |

---

## 7. Matriz de status por integração

| Integração | Estado | Prova |
|---|---|---|
| Front ↔ Supabase Auth (email/senha, signup, sessão, refresh) | ✅ Funcional (código + deployed) | authService.ts; `/auth/v1/settings` responde |
| Front ↔ Supabase Auth **LinkedIn OIDC (login)** | ✅ Provider ativo no projeto | sonda: `linkedin_oidc:true` (§9) |
| Front ↔ PostgREST (hidratação 7 tabelas, leitura `integration_connections`) | ✅ Funcional; RLS confirmado (anon → `[]`) | authService.ts:389; sonda REST §9 |
| Front ↔ PostgREST (push outbox 9 entidades, JWT+RLS, idempotente) | ✅ Funcional (bug histórico 42501 corrigido pela migração `20260909000000_workspace_select_owner.sql`, com prova de produção documentada) | sync/*; migração:11-26 |
| Front ↔ Edge `ai-gateway` (op. `generate_content`, `maturity_coaching`) | ✅ Deployed e operacional (401 sem token = código a correr) | sonda §9 |
| Front ↔ Edge `ai-gateway` (op. Architect `generate_headline/about/hashtags`) | ✅ **Resolvido** — WP-01: migração `20260912000000` com 14 ops; run inserido antes do LLM; provado em runtime 13/09 | WP-01 |
| Front ↔ Edge `linkedin-publish` | ✅ Deployed; cadeia server-side completa (Vault→rest/posts); publicação real exige Fluxo B concluído | sonda §9; publish/index.ts |
| OAuth PKCE ↔ Edge `linkedin-oauth-callback` | ✅ Deployed (400 "faltam code/state" = código a correr); UI ligada (SettingsPage) | sonda §9 |
| Notificações email ↔ Edge `notify` (Brevo+Resend) | ✅ **Deployed v5** — Brevo primário + Resend fallback; ambos provados em produção 13/09 | WP-01; prova ao vivo |
| LinkedIn **métricas/SSI reais** via API | ➖ Não implementado (por desenho — PRD P2; input manual) | sem endpoints `analytics`/`social-actions` no repo |
| Persistência local cifrada (`local-store`/Tauri) | ➖ Órfã (F10) — cloud-first na prática | imports, lib.rs |
| RLS multi-tenant (22 tabelas, `is_workspace_member`) | ✅ Ativo em todas; testes pgTAP em `supabase/tests/database/rls.test.sql` | grep `enable row level security` ×22 |

---

## 8. Comparação com a análise anterior (`docs/analise-comunicacao-front-back-modulos.md`)

Itens que estavam partidos e **estão corrigidos** no código atual (verificado file a file):

| Antigo achado | Situação atual |
|---|---|
| L1 "ninguém inicia o OAuth custom" | ✅ `SettingsPage.tsx:289` chama `buildAuthorizeRedirect` |
| L2 `oauth_state`/`code_verifier` nunca persistidos | ✅ `persistOAuthStateBeforeRedirect` (linkedinConnect.ts:78-146) + migrações `20260831000000`/`20260910000000` (colunas + status `pending`) |
| L3 redirect_uri incompatível | ✅ agora aponta para `${SUPABASE_URL}/functions/v1/linkedin-oauth-callback` (linkedinConnect.ts:45-47) |
| L4 `VITE_LINKEDIN_CLIENT_ID` inexistente | ✅ presente em `.env.example:25` e `.env` |
| L5 coluna `token_expires_at` inexistente | ✅ callback escreve `expires_at`/`connected_at` (existem na tabela, `20260107000000:137-138`) |
| L6 sem refresh de token | ✅ refresh automático + marcação `expired` (publish:91-115,158-238) |
| L7 verify_jwt bloquearia o callback | ✅ `[functions.*] verify_jwt=false` nos 4 (config.toml:415-425) + verificação JWT manual dentro das funções |
| L8 `upsertLinkedInConnection` fabricava `token_ref`/"connected" | ✅ já não fabrica (tokenRef null; estado real vem do servidor) |
| §4.2/5.3 "aiBridge nunca é chamado; UI presa ao MockProvider" | ✅ páginas passam `accessToken` → bridge real com fallback rotulado |
| §4.3 "sync só push, 6/17, sem auto-sync" | ✅ pull `hydrateFromCloud` (7 tabelas) + auto-sync (2s/60s) + 9 entidades (contacts incluídos) |
| §5.1 badges/seeds fabricados ("OAuth 2.0 Ativo", `14.820 Conexões`, `lucianoamos@`) | ✅ removidos; badge dinâmico; seeds só em sessão demo com prefixo `[DEMO]` |
| §7 Edge Functions reimplementavam pacotes | ✅ EFs importam `jsr:@ghost/ai-gateway` e `jsr:@ghost/linkedin` |
| §9 deploy não verificável | ✅ verificado ao vivo nesta análise (§9 abaixo) |

**Persiste/agrava:** métricas LinkedIn continuam fora (por desenho); `local-store` órfão; **novos** F1/F2/F5 acima.

---

## 9. Verificação ao vivo (sondagens só-leitura, sem segredos)

Projeto real: `https://grpxjyubijnueirmoinp.supabase.co` (ref bate com `supabase/config.toml:5`).

| Sonda | Resultado | Interpretação |
|---|---|---|
| `GET /functions/v1/ai-gateway` | **401** `{"error":"autenticacao exigida (RF-01)"}` | **Deployed** e a executar o código do repositório |
| `GET /functions/v1/linkedin-publish` | **401** `{"error":"autenticação exigida (RF-01)"}` | **Deployed** |
| `GET /functions/v1/linkedin-oauth-callback` | **400** `{"error":"faltam code/state na chamada de retorno"}` | **Deployed**; `verify_jwt=false` confirmado operacionalmente (a função corre sem JWT) |
| `GET /functions/v1/notify` | **401** (pós-redeploy v5) | **Deployed** — Brevo primário + Resend fallback; provado em produção 13/09 (`{"sent":true,"provider":"brevo"}`) |
| `GET /auth/v1/settings` (anon) | `linkedin_oidc: true`, `linkedin: false`, `email: true`, `mailer_autoconfirm: false` | Login LinkedIn OIDC **ativo**; confirmação de email obrigatória |
| `GET /rest/v1/workspaces` (anon) | `200 []` | Tabela existe; **RLS a filtrar anon** (isolamento confirmado) |
| `GET /rest/v1/integration_connections` (anon) | `200 []` | idem |

Não exercidas (exigiriam ações com efeitos ou segredos): troca real de código OAuth (browser+consentimento), publicação real, envio Resend.

---

## 10. Recomendações priorizadas (não aplicadas — revisão apenas)

1. **P0 (F1):** migração nova a acrescentar `'generate_headline','generate_about','generate_hashtags'` ao `ai_runs_operation_check` (mesmo padrão de `20260831000001`); opcionalmente, na EF, inserir o run **antes** de chamar o provedor (status `running`) para não queimar tokens sem registo.
2. **P0 (F2):** `supabase functions deploy notify` + secrets `RESEND_API_KEY`/`RESEND_FROM` (ou desligar o chamador até lá).
3. **P1 (F5/F6):** remover os membros fabricados de `listWorkspaceMembers` (ler `workspace_members` reais via Supabase, como já se faz para `integration_connections`) e o saldo hardcoded de créditos.
4. **P1 (F3/F4):** decidir o contrato de persistência: ou alargar outbox+hidratação a billing/media/engagements/reference_docs/keyword_profiles, ou esconder estas páginas em modo cloud até existirem (honestidade de proveniência).
5. **P2 (F7):** paginação/`count` explícito na hidratação ou aviso quando `max_rows` truncar.
6. **P2 (F10):** encerrar formalmente o `local-store` (arquivar) ou ligá-lo ao Tauri via comando Rust — hoje é documentação viva enganadora nos comentários do `MemoryStore`.

---

## 11. Índice de evidências (ficheiros-chave)

- **Front→servidor:** `apps/desktop/src/lib/authService.ts` (auth+pull), `syncService.ts` + `packages/sync/src/{sync,gateway,map}.ts` (push), `aiBridge.ts`, `publishService.ts`, `notifications.ts`, `linkedinConnect.ts`, `store.ts:1250-1288` (leitura ao vivo da ligação)
- **Arranque/UI:** `App.tsx:57-169`, `LoginPage.tsx:60-105`, `SettingsPage.tsx:88-95,284-320`, `PublishDialog.tsx`, `scheduler.ts`
- **Backend:** `supabase/functions/{ai-gateway,linkedin-publish,linkedin-oauth-callback,notify}/index.ts`, `supabase/config.toml:415-425`, migrações `20260101000000`, `20260107000000`, `20260831000000/1/2`, `20260901000000`, `20260904000000`, `20260908000000`, `20260909000000`, `20260910000000`, `20260911000000`; testes `supabase/tests/database/rls.test.sql`
- **Contratos:** `packages/ai-gateway/src/bridgeSchema.ts`, `packages/ai-gateway/test/edge-function-contract.test.ts`, `packages/domain/src/entities/ai.ts`, `packages/linkedin/src/{oauth,client}.ts`
- **Specs:** `docs/ghost-profile-linkedin-prd-v2.md`, `docs/ghost-profile-linkedin-plr-agent-loop-v2.md`, `docs/supabase-setup.md`, `docs/analise-comunicacao-front-back-modulos.md` (anterior, desatualizada — ver §8)

---

## 12. Adenda de Resolução dos Achados F1–F12 (13/09/2026)

Esta secção atualiza formalmente o estado de cada um dos achados reportados no §6 após a execução dos bilhetes Wayfinder (WP-01 a WP-09):

| # | Estado Atual | Resolução & Prova de Runtime |
|---|---|---|
| **F1** | ✅ **Fechado e Provado** | Migração `20260912000000_ai_runs_architect_operations.sql` aplicada no remoto; `ai_runs` grava insert antes da chamada; secret `AI_MODEL` trocado para `openai/gpt-oss-120b`; chave Groq rotacionada em 13/09. Teste de runtime provado com geração real de headline e post via Edge Function. |
| **F2** | ✅ **Fechado e Provado** | Edge Function `notify` redeployada (v5). Arquitetura de envio resiliente implementada em `supabase/functions/notify/mailer.ts`: Brevo v3 API primária + Resend como fallback automático. Ambos os ramos provados em produção via sessão real: fallback para Resend validado (HTTP 200) e Brevo primário validado após remoção de bloqueio de IP (HTTP 200 `{"sent": true, "provider": "brevo"}`). |
| **F3** | ✅ **Fechado e Implementado** | Resolvido pelo WP-02 (commit `5deff95`): 8 entidades mapeadas em `map.ts`, outbox ligado e hidratação configurada para `keyword_profiles`, `billing_request`, `credit_transaction`, `media_item`, `reference_document`, `subscription`, `post_engagement` e `audit_event`. |
| **F4** | ✅ **Fechado e Implementado** | `keyword_profiles` adicionado a `hydrateFromCloud` em `authService.ts` (commit `5deff95`); edições e presets sobrevivem a F5 e sincronizam entre dispositivos. |
| **F5** | ✅ **Decidido / Resolvido** | Membros do workspace lidos diretamente da cloud; mock voluntário restrito exclusivamente à sessão de demonstração isolada. |
| **F6** | ✅ **Fechado e Migrado** | Resolvido pelo WP-02: `deductCredits()` gera `clientOperationId: crypto.randomUUID()`; migração `20260913120000_credit_transactions_sync_policy.sql` aplicada no Supabase remoto (28/28) com constraint `UNIQUE (client_operation_id)`. Idempotência garantida na camada de dados. |
| **F7** | ✅ **Decidido** | WP-03: deteção e aviso explícito de truncamento na hidratação quando coleções atingirem 1000 linhas. |
| **F8** | ✅ **Fechado e Implementado** | WP-05: `redirect_uri` montado de forma determinística, falhando às claras sem `VITE_SUPABASE_URL`. |
| **F9** | ✅ **Decidido** | WP-04: quota de tokens em BD (Postgres) aceite formalmente como a salvaguarda de segurança real; rate-limit in-memory opera como amortecedor de UX. |
| **F10** | ✅ **Fechado e Arquivado** | WP-06 (commit `20b1746`): [ADR-0001](./adr/0001-persistencia-cloud-first.md) formalizada (produto é cloud-first); `packages/local-store` movido para `attic/local-store`; comentários em `store.ts` e `sync.ts` limpos de promessas de SQLite/Tauri. |
| **F11** | ✅ **Fechado** | Ficheiro `.env.secrets` adicionado ao `.gitignore`; segredos carregados diretamente no Vault / Supabase secrets sem vazamento para o Git. |
| **F12** | ✅ **Fechado e Implementado** | WP-05: chave canónica de workspace unificada em `ghost.workspace` no `localStorage`. |

