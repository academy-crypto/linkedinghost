# Análise — Comunicação Back↔Front, Proveniência de Dados, Integração LinkedIn e Conexão entre Módulos

> Revisão **somente leitura** (nenhum código foi alterado). Comparação com git ignorada a pedido — repositório clonado localmente.
> Escopo: `apps/desktop` (frontend React+Tauri), `supabase/` (backend: Postgres+RLS, Auth, Edge Functions em Deno), `packages/*` (libs de domínio partilhadas).
>
> **⚠️ Documento histórico** — Esta análise reflete o estado do repositório em **~08/09/2026**. Todos os achados L1–L8 e demais problemas foram corrigidos na execução subsequente (WP-01 a WP-07, 13/09/2026). Ver §13 (adenda) para o estado resolvido. Documento supersedido por [`docs/arquitetura-analise-integracoes-2026-09.md`](./arquitetura-analise-integracoes-2026-09.md) (com Adenda §12).

---

## 1. Veredito executivo

| Pergunta | Resposta curta |
|---|---|
| O back-end está a comunicar com o front-end? | **Parcialmente.** Existem 4 canais reais e bem construídos no código (Auth, leitura do workspace, push de sync, Edge Functions), mas 1 deles nunca é chamado pela UI e os outros cobrem apenas uma fração do produto. |
| Os dados que o front consome vêm do servidor? | **Não, em regra.** Todas as páginas leem do `MemoryStore` local (memória volátil). O único dado lido do servidor é o `workspace` no arranque/login. Nunca existe *pull* da cloud para o cliente — a sync é só push (local→cloud) e abrange 6 de ~17 entidades. |
| A integração LinkedIn do utilizador com a plataforma está a funcionar? | **Não de ponta a ponta.** O login LinkedIn (Supabase OIDC) funciona; a *publicação real* no LinkedIn está partida em ≥5 pontos independentes (ver §6). Hoje, publicar = modo demo simulado ou erro "sem ligação LinkedIn ativa". |
| Como se conectam os módulos? | Grafo em §2. Destaque: `packages/local-store` (SQLite cifrado) **não está ligado a nada** — a persistência "real" descrita nos comentários não existe (`src-tauri` só tem o comando `greet`). |


---

## 2. Mapa de módulos e grafo de dependências

### 2.1 Inventário

| Módulo | Papel | Estado na runtime |
|---|---|---|
| `apps/desktop` | Frontend React 18 + Zustand + Vite; empacotado por Tauri 2 (desktop) e servível como web (Vercel, `vercel.json`) | Ativo — é a aplicação toda |
| `packages/domain` | Entidades e regras puras (workspace, content, gate, maturity, billing, networking, engagement) | Ativo, importado por todos |
| `packages/content-engine` | Auditoria de perfil, calendário, geração determinística de rascunho (`generateFirstDraft`) | Ativo (roda no browser) |
| `packages/ai-gateway` | `AiGateway` (quota/idempotência) + `MockProvider`/`OpenAICompatibleProvider` + zod schemas do bridge | **Parcialmente morto**: UI usa só o caminho Mock (ver §5.3) |
| `packages/analytics` | `computeWorkspaceAnalytics` (agregações determinísticas de dados locais) | Ativo (roda no browser) |
| `packages/concierge` | Motor determinístico de pacote concierge | Ativo (roda no browser) |
| `packages/linkedin` | OAuth PKCE + cliente API `rest/posts`/`userinfo` | **Morto no produto** — só é invocado por `linkedinConnect.ts`, que não tem chamadores de UI (§6.3) |
| `packages/sync` | `SyncEngine` (outbox→cloud) + `SupabaseGateway` + mapa entidade→tabela | Ativo mas limitado (§4.3) |
| `packages/local-store` | SQLite cifrado, repositories, schema local, criptografia de chaves | **Órfão**: não é dependência de `apps/desktop` (ver `apps/desktop/package.json`), só aparece em comentários (`store.ts:41,224`); Tauri não expõe comandos (`src-tauri/src/lib.rs` = `greet`) |
| `supabase/functions/*` | `ai-gateway`, `linkedin-oauth-callback`, `linkedin-publish`, `notify` (Deno) | Deployável; verificação de deployment em §9 |
| `supabase/migrations/*` | 22 tabelas, RLS por `is_workspace_member`, Vault RPCs | Schema no servidor |

### 2.2 Grafo (declarado e real)

```mermaid
graph TD
  subgraph Frontend [apps/desktop — browser/webview]
    PAGES[Páginas *Page.tsx] --> APPSTATE[lib/appState.ts — zustand + localStorage]
    PAGES --> STORE[lib/store.ts — MemoryStore]
    PAGES --> BRIDGE[lib/aiBridge.ts]:::dead
    PAGES --> PUBSVC[lib/publishService.ts]
    PAGES --> SCHED[lib/scheduler.ts 60s]
    PAGES --> NOTIF[lib/notifications.ts]
    PAGES --> AUTHSVC[lib/authService.ts]
    SYNC[lib/syncService.ts] --> ENGINE[@ghost/sync]
    PAGES -. botão Sincronizar .-> SYNC
  end

  STORE --> DOMAIN[@ghost/domain]
  STORE --> CE[@ghost/content-engine]
  STORE --> AN[@ghost/analytics]
  BRIDGE --> AIGW[@ghost/ai-gateway schemas]
  PUBSVC --> SCHED
  AUTHSVC --> SB[(Supabase Auth + Postgres)]
  ENGINE --> SB
  ENGINE -. mapa .-> TBL[(tabelas cloud)]
  BRIDGE -. fetch POST .-> EF1[[Edge: ai-gateway]]:::dead
  PUBSVC -. fetch POST .-> EF2[[Edge: linkedin-publish]]
  NOTIF -. fetch POST .-> EF3[[Edge: notify]]
  LIO[[Edge: linkedin-oauth-callback]] -.->|escreve token| VAULT[(Vault)]
  EF2 --> VAULT
  EF2 --> LI[(API LinkedIn rest/posts)]
  LCB[lib/linkedinConnect.ts] --> LIPKG[@ghost/linkedin]:::dead
  PAGES -. nenhum chamador .-> LCB
  LS[@ghost/local-store]:::orphan
  LIO -. procura state em .-> TBL

  classDef dead stroke-dasharray: 5 5,color:#b91c1c
  classDef orphan stroke-dasharray: 5 5,color:#a16207
```

**Ligações declaradas mas não usadas:** `@ghost/linkedin` (só via `linkedinConnect.ts`, sem chamadores de UI), `@ghost/ai-gateway` bridge de verdade (`aiBridge.ts` só é exercido por testes). **Usadas sem ligação de ida:** nenhuma página lê dados de negócio do Supabase. **Dependências não declaradas:** nenhuma detetada nos imports `@ghost/*` entre packages (o grafo declarado bate com o real, exceto `local-store`, que ninguém no runtime consome).

---

## 3. Caminho de bootstrap real (o que acontece quando a app abre)

1. `App.tsx:57-119` — `handleOAuthCallback()` → consome hash do redirect OIDC; `restoreSession()`; `subscribeAuth`.
2. Com sessão: `fetchWorkspaceFromCloud()` (`authService.ts:311-345`) lê `workspace_members` → `workspaces`. **Este é o único SELECT de dados de negócio que o frontend faz ao servidor.**
3. Sem workspace na cloud → Onboarding cria tudo no `MemoryStore` local (`OnboardingPage.tsx:181-232`).
4. Páginas: `store.listXxx()` — **sempre memória local**.
5. Timer de 60 s (`App.tsx:122-142`) corre `runPublishCycle` → `publishToLinkedIn` → Edge Function.
6. Recarregar a página (F5): **tudo desaparece menos sessão+workspace** (`appState.ts:42-43` guarda só `ghost.session` e `ghost.workspace` em localStorage). O outbox do `MemoryStore` vive em `store.ts:250` — entra com ele o "histórico por sincronizar".

> Consequência prática: num build web (Vercel) ou Tauri sem o backend Rust do `local-store`, **a app não é persistente**. Na primeira versão a funcionar "na cloud", o utilizador autenticado noutro dispositivo vê uma conta vazia, porque não existe caminho de leitura cloud→front.

---

## 4. Canais front↔back — inventário completo

### 4.1 Confirmados e ligados

| # | Canal | Ficheiro | Verificação |
|---|---|---|---|
| 1 | **Supabase Auth** (password + `linkedin_oidc` c/ fallback provider `linkedin` legacy) | `authService.ts:114-210` | Real; `.env` tem `VITE_SUPABASE_URL`+`ANON_KEY` → modo cloud ativo localmente |
| 2 | **Leitura do workspace** (`workspace_members`,`workspaces`) | `authService.ts:311-345`, chamado em `App.tsx:73,101` | Real. Colunas batem com `20260101000000` + `20260908000000_workspace_quota.sql` |
| 3 | **Push outbox→cloud** (`SupabaseGateway.upsert/delete` com JWT do user → RLS por utilizador) | `syncService.ts:38-56` → `packages/sync/gateway.ts:28-50` | Real, mas: só botão do Dashboard (`DashboardPage.tsx:81-89`), sem auto-sync periódico; sem cloud cai em `DemoGateway` que finge sucesso (`syncService.ts:9-17`) |
| 4 | **POST `/functions/v1/linkedin-publish`** (JWT sessão; token LinkedIn server-side) | `publishService.ts:56-63` ← `PublishDialog.tsx:42` + `scheduler.ts:97` | Canal construído corretamente, **mas falha sempre no servidor (§6)** |
| 5 | **POST `/functions/v1/notify`** (e-mail Resend server-side) | `notifications.ts:54-61`, chamado `App.tsx:131` | OK (degrada para console sem token) |

### 4.2 Canais mortos (código existe, ninguém chama)

| Canal | Prova |
|---|---|
| **`aiBridge.ts` → POST `/functions/v1/ai-gateway`** — IA real do servidor | `generateWithAiBridge` só aparece em `aiBridge.ts` e `aiBridge.test.ts` (grep em `src/**`). Nenhuma página o importa. |
| **OAuth LinkedIn custom (PKCE próprio)** — `linkedinConnect.buildAuthorizeRedirect` → `/functions/v1/linkedin-oauth-callback` | `buildAuthorizeRedirect` só tem chamadores em `linkedinConnect.test.ts`. O `packages/linkedin` (oauth+client) fica morto por arrasto. |
| **Edge Function `ai-gateway`** (rate-limit, quota, idempotência, Vault) | Sem chamador no produto; só a test suite de contrato `packages/ai-gateway/test/edge-function-contract.test.ts`. |

### 4.3 Cobertura da sync: o push cobre pouco

`ENTITY_TABLES` (`packages/sync/src/map.ts:6-24`) define 17 entidades, mas o `MemoryStore` só enfileira operações para **6**:

- ✅ `workspace` (criação/atualização), `story_bank_item` (CRUD), `content_item` (upsert), `calendar_entry` (upsert/update), `lead` (CRUD), `maturity_snapshot` (insert) — grelhado em `store.ts:311,421,447,467,479,494,592,622,652,730,752,759,1183`.
- ❌ **Nunca sincronizam**: `contact`, `redaction_rule`, `keyword_profile`, `reference_document`, `ai_run`, `integration_connection`, `subscription`, `billing_request`, `credit_transaction`/`media_item`, `post_engagement`, `audit_event`.

Contactos (o CRM central do produto) nunca saem do dispositivo. O mapa `integration_connection → integration_connections` existe mas nada o usa (§6).

---

## 5. Proveniência dos dados exibidos por página

**Resumo: 0 páginas leem dados de negócio do servidor. Tudo é `MemoryStore`.** Além disso:

### 5.1 Dados fabricados apresentados como reais

| Local | Fabrico |
|---|---|
| `DashboardPage.tsx:96-156` | Com store vazia, injeta **3 posts falsos** (`"template_offline"`) — "Como reduzimos o tempo de onboarding… 40%" etc. — com `createdAt` relativo, parecendo atividade real |
| `CalendarPage.tsx:154-198` | Enche semanas com **5 entradas seed** (`id: "seed-1"…"seed-5"`, "programação modelo da demo editorial") |
| `CalendarPage.tsx:302,581` | Data "hoje" **hardcoded** `2026-09-15` (também em `handleToday`) |
| `SettingsPage.tsx:349` | Fallback literal `lucianoamos@gmail.com · 14.820 Conexões de 1º grau` |
| `SettingsPage.tsx:291-293` | Badge **"OAuth 2.0 Ativo"** estático — não reflete estado real (a ligação OAuth real não existe, ver §6) |
| `ConciergePage.tsx:271-292` | Respostas do concierge com texto de audit/preenchimento hardcoded no ramo de fallback |

### 5.2 Botões que sincronizam nada

| Botão | Comportamento real |
|---|---|
| Analytics → "Sincronizar" (`AnalyticsPage.tsx:205-213`) | Toast "A sincronizar dados de engajamento do LinkedIn…" → apenas chama `load()` que re-lê o **MemoryStore local**. Nenhuma chamada de rede. |
| Leads → "Sincronizar LinkedIn" (`LeadsPage.tsx:345-355`) | Toast idêntico; nenhum pedido ao servidor nem à API LinkedIn. |
| Settings → "Testar Sincronização" (`handleTestSync`) | Teste local de configuração, não exercita o fluxo LinkedIn. |

### 5.3 Geração de IA no produto = sempre local/determinística

- `CalendarPage.tsx:327` com toggle `useAI=true` (`CalendarPage.tsx:62`) → `generateDraftWithAI(store, ws, baseInput)` **sem providerFactory** → default `MockProvider` (`generateAi.ts:45`) → texto literal `"[resposta mock] …"` (`providers.ts:33`).
- `ArchitectPage.tsx:151` idem; `generateArchitect.ts:38` idem.
- `maturityCoach.ts:43,50-52`: usa `providerFromEnv()`, mas `readEnv()` devolve `{}` no browser (`providers.ts:101`) → sempre Mock → cai no ramo "determinístico".
- Conclusão: **a Edge Function `ai-gateway` (que está pronta, com quota/idempotência/rate-limit) é código morto para o utilizador final**; o utilizador vê "IA" que é template local. O único consumidor real do backend de IA seria `aiBridge.ts` — nunca chamado.

### 5.4 Quota de IA

`workspaces.ai_quota_used_tokens` é atualizada pela Edge Function (`ai-gateway/index.ts:247-251`) mas o front: (a) nunca a re-lê depois do login (`fetchWorkspaceFromCloud` só corre em eventos de auth); (b) o gateway local lê quota do `MemoryStore.quotas` (`store.ts:1064-1076`), nunca do registo server-side. Com a UI a usar MockProvider, o contador é decorativo.

---

## 6. Integração LinkedIn do utilizador → plataforma Ghost

### 6.1 O que hoje funciona

```
LoginPage "Continuar com LinkedIn"
  → authService.signInWithLinkedIn()                 (authService.ts:149)
  → Supabase signInWithOAuth(linkedin_oidc,
       scopes: openid profile email w_member_social) (authService.ts:181-187)
  → redirect LinkedIn → volta com sessão Supabase
  → App.tsx handleOAuthCallback/SIGNED_IN            (App.tsx:66-116)
  → user {name, avatarUrl, linkedinId=sub, provider:'linkedin'}  (authService.ts:74-111)
  → Onboarding: upsertLinkedInConnection(scopes)    (OnboardingPage.tsx:228-232)
```

Isto dá **identidade** (nome/foto/sub) — suficiente para personalizar a UI. **Não dá token de API publicável à plataforma.** O `w_member_social` fica no provider OIDC do Supabase Auth e não é materializado em lado nenhum que o `linkedin-publish` consiga usar.

### 6.2 O fluxo que daria o token (existe, mas partido)

```
[deveria:] front inicia OAuth PKCE → LinkedIn → Edge linkedin-oauth-callback
           → troca code por token → Vault `linkedin_token_<wsId>`
           → integration_connections.status='connected'
           → linkedin-publish lê Vault → API rest/posts
```

### 6.3 Pontos de rutura (todos independentes — corrigir um não desbloqueia o fluxo)

| # | Rutura | Evidência |
|---|---|---|
| L1 | **Ninguém inicia o OAuth custom**: `buildAuthorizeRedirect` não é chamado por nenhuma página/componente (só testes) | grep §4.2 |
| L2 | **`oauth_state`/`code_verifier` nunca são persistidos**: o callback exige linha em `integration_connections` com `oauth_state=state` (callback:61-69); não existe nenhum código (front ou back) que crie essa linha antes do redirect. O front `upsertLinkedInConnection` nem sequer faz enqueue para sync (`store.ts:1210-1242` — sem `this.enqueue`) | grep: `oauth_state` só na migration, no callback e no mapa; nunca escrito |
| L3 | **redirect_uri incompatível**: o front monta `${origin}/oauth/linkedin/callback` (`linkedinConnect.ts:39`) mas o callback espera `${SUPABASE_URL}/functions/v1/linkedin-oauth-callback` (`callback/index.ts:21`). A rota `/oauth/linkedin/callback` não existe (Vite SPA com rewrite catch-all `vercel.json:7` → devolve index.html, o `code=` nunca chega à função) | — |
| L4 | **`VITE_LINKEDIN_CLIENT_ID` não existe** (nem em `.env` nem `.env.example`); `linkedinConnect.ts:30-33` falha sempre com "Requer configuração do client_id" | `.env` só tem `LINKEDIN_CLIENT_ID` server-side |
| L5 | **Coluna inexistente parte o callback**: update escreve `token_expires_at` (`callback:105`) — a tabela só tem `expires_at` (`20260107000000:138`; migração OAuth só adicionou `oauth_state`/`code_verifier` — `20260831000000`). PostgREST rejeita → o callback responde 500 "falha a atualizar a ligação" **depois** de guardar o token no Vault → ligação fica por marcar e o token órfão | grep `token_expires_at`: 1 hit, só no código da função |
| L6 | **Contradiction de expiração**: `linkedin-publish` lê `conn.expires_at` (`publish:76,83`) — coluna que o callback nunca consegue preencher (L5); e **não há refresh de refresh-token** (o `refresh_token` do LinkedIn é descartado; o comentário `publish:12` assume "sem refresh — ver tracker"). Token LinkedIn expira em ~60 dias → publicação morre sozinha | — |
| L7 | **verify_jwt**: o callback recebe o redirect do browser **sem JWT de sessão**. `supabase/config.toml` não tem secção `[functions.*]` (por omissão `verify_jwt=true` nos CLI modernos) e o comentário de deploy do callback não refere `--no-verify-jwt` (ao contrário de `ai-gateway:19` e `linkedin-publish:16`) → em deploy padrão, o callback devolve 401 antes de correr | config.toml lido; greps § |
| L8 | **Estado fake no front**: `upsertLinkedInConnection` inventa `tokenRef:"oauth_token_ref"`, `expiresAt:+60d`, `status:'connected'` (`store.ts:1228-1241`) sem qualquer troca OAuth — o ProgressPage mostra "Ligada" (`ProgressPage.tsx:109-110,208`) enquanto a publicação real falha sempre | — |

### 6.4 Publicação (quando o token existir)

O desenho está correto e defensivo: `publishService` nunca vê o token LinkedIn (só JWT de sessão, `publishService.ts:29-37`); a função valida JWT → `is_workspace_member` → ligação `connected` → Vault → `POST https://api.linkedin.com/rest/posts` com `LinkedIn-Version: 202401` → exige `x-restli-id` real (`publish:142-147`). RF-05 (confirmação explícita) cumprido em `PublishDialog.tsx:101-113` e `client.ts:91-93`. O scheduler de 60 s (`App.tsx:122-142`, `scheduler.ts:133-190`) tem locks/idempotência bem implementados. **Hoje, em runtime real, cada ciclo marca `publish_error: "sem ligação LinkedIn ativa"` e as entradas mantêm-se `scheduled` para sempre** (retry infinito sem desbloqueio).

Nota de contrato: `author: urn:li:person:${authorUrn}` (`publish:110`) assume `authorUrn` **sem** prefixo; `user.linkedinId` do OAuth OIDC é exatamente `urn:li:person:<sub>` (`authService.ts:96-99`; no demo, linha 166). Se algum chamador passar `user.linkedinId` como `authorUrn`, produz-se `urn:li:person:urn:li:person:<sub>` — armadilha de formato (`PublishDialog`/scheduler omitem o campo → caminho seguro via `/userinfo`, `publish:101-105`).

### 6.5 Métricas/SSI do LinkedIn

Não existe recolha de métricas da API (nada de `social-actions`, `analytics`, `composites`, SSI real no código — o `ssi.ts` do front e o `contacts_priority`/SSI das migrações pressupõem input **manual**). `post_engagements` é alimentado à mão pelo utilizador (`DashboardPage.tsx:61-79`). Coerente com PRD v2 (`docs/ghost-profile-linkedin-prd-v2.md:86`: *"Integração LinkedIn autorizada — P2, Fase seguinte"*), mas **incoerente com a UI**, que anuncia sincronização automática (§5.1/5.2).

---

## 7. Duplicação servidor↔pacotes (contrato mantido à mão)

As Edge Functions **não importam** os packages do monorepo (Deno/jsr não pode importar o build TS local) → reimplementam a lógica:

- `supabase/functions/ai-gateway/index.ts` reimplementa prompt/quota/run em vez de `packages/ai-gateway` — o `SYSTEM_PROMPT` da função (`:96-98`) é genérico, os templates por operação de `packages/ai-gateway/src/prompts.ts` nunca correm no servidor (divergência assumida em comentário `:37-39`).
- `linkedin-publish` reimplementa o `createPost` de `packages/linkedin/client.ts:90-134` (payload identicamente clonado — Duplicated Code, um vai mudar e o outro ficar para trás).
- Contrato partilhado só nos schemas zod (`bridgeSchema.ts`) testados em `packages/ai-gateway/test/edge-function-contract.test.ts`. As versões de prompt (`OPERATION_PROMPT_VERSIONS`, `ai-gateway/index.ts:40-55`) são **código morto dentro da própria função** (nenhum uso além da declaração).

---

## 8. Segurança — o que está bem e o que exige atenção

**Bem desenhado (manter):**
- Nenhum segredo no bundle: IA, LinkedIn e Resend só server-side; cliente manda apenas o JWT de sessão (`aiBridge/publishService/notifications` seguem o mesmo padrão, corretamente).
- `get_vault_secret`/`vault_create_secret` restritos a `service_role` (`20260901000000_security_hardening.sql:66-86`); sem fallback anon para `adminClient` nas funções.
- RLS em todas as 22 tabelas via `is_workspace_member` (security definer) — padrão consistente.
- Demo gate explícito (`authService.ts:61-64`, AA-02): produção sem env não cai silenciosamente em demo; `DemoGateway` marca `demo:true` e o `scheduler` **recusa** marcar sucesso em demo (`scheduler.ts:111-114`).
- CORS `*` mas endpoints exigem Bearer — aceitável para Edge Functions Supabase.

**Atenção:**
1. `state` OAuth (L1-L8) é o único CSRF guard do callback; enquanto o fluxo existir sem escrita de `oauth_state`, é irrelevante — mas ao ativar o fluxo, garantir que a linha fica presa ao utilizador (o callback usa service_role e **não valida** que quem iniciou é o dono do workspace — só compara `state`, o que é defensável com state aleatório por sessão).
2. `.env` local contém chaves reais (anon key + client secret LinkedIn). Verificar que está no `.gitignore` e **nunca** o enviar para o repo (não verificado aqui, git fora de escopo).
3. Rate-limit `ai-gateway` é in-memory por instância Deno (reconhecido no próprio código, `:57-65`) — não substitui a quota de BD debaixo de escala.
4. `LINKEDIN_CLIENT_SECRET` também pode viver em Vault (`callback:44-53`) — preferir Vault do que `Deno.env` partilhado.
5. `expiresIn` default 86 400 s no callback (`:89`) ignora o refresh token que o LinkedIn devolve — ver L6.

---

## 9. Não verificável nesta revisão (executar manualmente)

O sandbox bloqueou rede externa, logo **não confirmei que as 4 Edge Functions estão deployed** no projeto `grpxjyubijnueirmoinp`. Verificar:

```bash
# 401 = deployed e a exigir JWT; 404 = não deployed. (Sem segredos.)
curl -i -X POST https://grpxjyubijnueirmoinp.supabase.co/functions/v1/ai-gateway -H 'Content-Type: application/json' -d '{}'
curl -i -X POST https://grpxjyubijnueirmoinp.supabase.co/functions/v1/linkedin-publish -H 'Content-Type: application/json' -d '{}'
curl -i "https://grpxjyubijnueirmoinp.supabase.co/functions/v1/linkedin-oauth-callback?code=x&state=y"   # 401 também denuncia verify_jwt sem bypass
```

Confirmações adicionais no dashboard Supabase: provider `linkedin_oidc` ativo em Authentication → Providers; `supabase migration list` (a L5 prova que a migração do OAuth está **desatualizada** face ao código da função); `vault.secrets` para `AI_PROVIDER_API_KEY`/`LINKEDIN_*`.

---

## 10. Achados por eixo (formato code-review)

### Eixo Espec (PRD/PLR → implementação)

| Requisito | Estado |
|---|---|
| "Nunca publicar sem aprovação explícita" (PRD:34, RF-05) | ✅ Implementado (`client.ts:91`, `PublishDialog.tsx`, `publishService.ts:40-42`) |
| "Só API autorizada, sem scraping" (PRD:43, ADR-004) | ✅ Por construção (e os "botões LinkedIn" são UI, não automação — mas ver §5.2: induzem em erro o utilizador) |
| "Integração LinkedIn autorizada" (PRD:86, P2) | ❌ Não funciona de ponta a ponta (§6.3, 8 ruturas) |
| Sync local↔cloud com isolamento por utilizador | ⚠️ Só push, 6/17 entidades, sem pull, sem auto-trigger (§4.3) |
| IA server-side segura com quota | ⚠️ Construída mas órfã — UI presa ao MockProvider (§4.2, §5.3) |
| Persistência real (SQLite cifrado/Tauri) | ❌ Não existe — `local-store` órfão, Rust sem comandos (§2.1) |

### Eixo Standards (baseline de smells — sempre juízos, não violações duras)

- **Dead code / Speculative Generality**: `aiBridge.ts`, `linkedinConnect.ts`, `packages/linkedin` no web, `packages/local-store`, `OPERATION_PROMPT_VERSIONS`. → ligar ou remover.
- **Duplicated Code**: payload/publish `packages/linkedin/client.ts` vs `functions/linkedin-publish`; PRD duplicado na raiz e em `docs/`. → a função deveria importar o pacote (via npm/jsr) ou gerar código do mesmo contrato.
- **Mysterious Name / dados fabricados**: `template_offline`, `seed-N`, "OAuth 2.0 Ativo" estático, fallback `14.820 Conexões` — nomes e textos que apresentam fabrico como realidade. → badge de origem (há `SourceBadge.tsx`! usá-lo nestes casos) e secções "demo" explícitas.
- **Shotgun Surgery latente**: mudança de uma entidade exige tocar `map.ts` + `store.ts` (enfileirar) + migration — três sítios sem teste de contrato que os ate (só maturidade snapshots/documentação fazem-no manualmente).
- **Refused Bequest (parcial)**: `AppStore` declara contrato para implementação Rust que não existe; o MemoryStore "herda" e ignora persistência/segurança (`crypto.ts` nunca corre no browser).

---

## 11. Recomendações priorizadas (nenhuma aplicada)

1. **P0 — Publicação LinkedIn de facto** (sequência mínima): ligar UI ao `buildAuthorizeRedirect`; escrever linha `integration_connections` com `oauth_state`+`code_verifier` **antes** do redirect (via user JWT + RLS); usar `redirect_uri = ${SUPABASE_URL}/functions/v1/linkedin-oauth-callback` (e registá-lo no portal LinkedIn); criar `token_expires_at` (ou renomear p/ `expires_at`) em migração nova; guardar/expirar refresh token; redeployar callback com `--no-verify-jwt`; devolver HTML/redirect amigável pós-callback (hoje mostra JSON cru).
2. **P0 — Proveniência honesta**: remover/toast "demo" dos botões "Sincronizar LinkedIn" (Analytics/Leads) e dos seeds do Calendar/Dashboard; o badge "OAuth 2.0 Ativo" deve vir de `getLinkedInConnection` real.
3. **P1 — Fechar o loop cloud→front**: `hydrateFromCloud()` no arranque (select `content_items`, `story_bank_items`, `calendar_entries`, `leads`, `maturity_snapshots`) para que F5/troca de dispositivo não apague a conta.
4. **P1 — Ligar a IA real**: substituir `MockProvider` default em Calendar/Architect por `generateWithAiBridge` com fallback explícito a determinístico (o bridge + a função já existem e batem contrato).
5. **P1 — Alargar outbox** a `contact`, `redaction_rule`, `keyword_profile` (e demais entidades do `map.ts`), e disparar `runSync` periódico + pós-mutação, não só no botão.
6. **P2 — Persistência real**: ligar `local-store` ao desktop via `tauri-plugin-sql`/comandos Rust, ou declarar oficialmente local-store como não-funcional e assumir cloud-first.
7. **P2 — Fonte única de verdade servidor/pacotes**: publicar `@ghost/linkedin` e `@ghost/ai-gateway` como pacotes importáveis em Deno para as Edge Functions deixarem de reimplementar.
8. **P2 — Deploy checklist** automatizado (migrations x colunas usadas pelas funções; verify_jwt x callback; env x VITE_*) — a classe dos bugs L3-L7 é detetada por 1 teste de contrato no CI.

---

## 12. Ficheiros-chave para navegação rápida

- Front→server: `apps/desktop/src/lib/authService.ts`, `syncService.ts`, `aiBridge.ts` (morto), `publishService.ts`, `notifications.ts`, `linkedinConnect.ts` (morto)
- Estado local: `apps/desktop/src/lib/store.ts` (MemoryStore, outbox), `appState.ts` (localStorage)
- Backend: `supabase/functions/*/index.ts`; `supabase/migrations/20260107000000_remaining_entities.sql` (tabelas base), `20260831000000_integration_connections_oauth.sql`, `20260901000000_security_hardening.sql` (Vault RPCs)
- Contratos: `packages/sync/src/map.ts`, `packages/ai-gateway/src/bridgeSchema.ts`, `packages/ai-gateway/test/edge-function-contract.test.ts`
- Specs: `docs/ghost-profile-linkedin-prd-v2.md`, `ghost-profile-linkedin-plr-agent-loop-v2.md`

---

## 13. Adenda de Resolução — 14/09/2026 (pós-WP-01 a WP-07)

Esta análise reflete o estado em **~08/09/2026**. Todos os achados abaixo foram resolvidos. A adenda completa está em [`docs/arquitetura-analise-integracoes-2026-09.md §12`](./arquitetura-analise-integracoes-2026-09.md); este resumo foca nos itens específicos desta análise.

### Veredito executivo atualizado (14/09/2026)

| Pergunta | Resposta original | Resposta atual |
|---|---|---|
| O back-end está a comunicar com o front-end? | Parcialmente (4 canais, 1 morto) | ✅ **Sim, de forma efetiva.** 5 canais ativos: Auth, pull cloud→front (7 tabelas), push outbox (9 entidades, auto-sync 2s/60s), Edge `ai-gateway`, `linkedin-publish`, `linkedin-oauth-callback`, `notify` |
| Os dados que o front consome vêm do servidor? | Não, em regra (só workspace) | ✅ **Em regra sim.** `hydrateFromCloud` puxa 7 tabelas no login; mutações vão para cloud via outbox com JWT+RLS |
| A integração LinkedIn está a funcionar? | Não de ponta a ponta (≥5 ruturas) | ✅ **Sim.** Login OIDC ativo; OAuth PKCE completo (CSRF por state, PKCE S256, token no Vault, refresh automático, publicação real via `linkedin-publish`) |
| Como se conectam os módulos? | `local-store` órfão; `aiBridge` morto | ✅ `local-store` arquivado em `attic/` (ADR-0001 cloud-first); `aiBridge` → `/functions/v1/ai-gateway` com fallback; EFs importam `jsr:@ghost/ai-gateway` e `jsr:@ghost/linkedin` |

### Ruturas L1–L8 — estado resolvido

| # | Rutura original | Estado 14/09 |
|---|---|---|
| L1 | Ninguém inicia o OAuth custom | ✅ `SettingsPage.tsx:289` chama `buildAuthorizeRedirect` |
| L2 | `oauth_state`/`code_verifier` nunca persistidos | ✅ `persistOAuthStateBeforeRedirect` + migrações `20260831000000`/`20260910000000` |
| L3 | `redirect_uri` incompatível | ✅ Aponta para `${SUPABASE_URL}/functions/v1/linkedin-oauth-callback` |
| L4 | `VITE_LINKEDIN_CLIENT_ID` inexistente | ✅ Presente em `.env.example` e `.env` |
| L5 | Coluna `token_expires_at` inexistente | ✅ Callback escreve `expires_at`/`connected_at` (existem na tabela) |
| L6 | Sem refresh de token | ✅ Refresh automático + marcação `expired` em `linkedin-publish` |
| L7 | `verify_jwt` bloquearia o callback | ✅ `verify_jwt=false` nos 4 (config.toml) + verificação JWT manual dentro das funções |
| L8 | `upsertLinkedInConnection` fabricava `tokenRef`/`"connected"` | ✅ `tokenRef: null`; estado real vem do servidor |

### Recomendações §11 — estado

| # | Recomendação original | Estado 14/09 |
|---|---|---|
| P0 — Publicação LinkedIn de facto | L1–L8 resolvidos | ✅ Completo |
| P0 — Proveniência honesta | Seeds, badges, botões fake | ✅ Seeds só em demo com prefixo `[DEMO]`; badge dinâmico; botões "Sincronizar" reais ou removidos |
| P1 — Fechar loop cloud→front | `hydrateFromCloud` | ✅ 7 tabelas hidratadas no login |
| P1 — Ligar a IA real | `aiBridge` → EF | ✅ Ligado com fallback rotulado |
| P1 — Alargar outbox | 6→9 entidades + `contact`, `redaction_rule`, `keyword_profile` | ✅ 9 entidades + `keyword_profiles` em hydration |
| P2 — Persistência real | `local-store` ou cloud-first | ✅ Cloud-first (ADR-0001); `attic/local-store` |
| P2 — Fonte única servidor/pacotes | EFs reimplementavam | ✅ EFs importam `jsr:@ghost/ai-gateway` e `jsr:@ghost/linkedin` |
| P2 — Deploy checklist | Automatizado | ✅ `scripts/deploy-checklist.mjs` + CI |

**Suite de testes em 13/09/2026: 435 testes, 0 falhas, 0 skipped.**

