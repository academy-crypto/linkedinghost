# Investigação: Estado Atual — Integrações, Dados e Conteúdo

> Commit analisado: `d45e3c0d5c26caf13cfb6c09a0626d307c69f8d4` · Branch: `master` · Data: `2026-09-16`

Âmbito: leitura estática do HEAD, sem execução. Nenhum ficheiro do produto foi alterado. Este é o único artefacto criado
(`docs/research/` não existia neste commit; `docs/research/ghost-profile-current-state-integrations-content.md` não existia,
logo não houve colisão de nome).

---

## Resumo executivo

**O que é real e funcional (código + migrations verificados):**

- Existe **publicação direta no LinkedIn por API oficial**, server-side, via Edge Function `linkedin-publish` →
  `POST https://api.linkedin.com/rest/posts` (scope `w_member_social`). O token LinkedIn **nunca** toca o renderer: vive no
  Supabase Vault sob `linkedin_token_<workspace_id>`.
- Existe **OAuth 2.0 Authorization Code + PKCE (S256)** real, com `state` persistido em `integration_connections`
  (`oauth_state`, `code_verifier`) e troca de código server-side no callback. **Também existe refresh automático de token**
  em `linkedin-publish` (âmbito `refresh_token`), incluindo marcação `expired` e reescrita no Vault.
- Existe **gate humano explícito**: `createPost` rejeita publicação sem `confirmed: true`
  (`packages/linkedin/src/client.ts:110`), e o diálogo exige checkbox + botão.
- Existe **motor de IA real** (Groq/OpenAI-compatível) com quota por workspace, rate limit por JWT, idempotência por
  `idempotency_key` e registo de execução em `ai_runs` **antes** do primeiro token.
- Existe **Content Gate determinístico** (`runGate`) que corre sobre o conteúdo gerado, com loop de correção (até 3 iterações)
  no motor local.
- Existe **schema real com RLS por workspace** para contactos (incluindo `tier` e `connection_phase`), calendário, stories,
  media, ai_runs, engagements e integrações.

**O que é mock, estático ou parcial:**

- **O agendamento não tem scheduler server-side.** O ciclo corre em `setInterval(60_000)` dentro do renderer
  (`apps/desktop/src/App.tsx:218`). App fechado ⇒ nada publica. Não há cron em `vercel.json` nem em
  `.github/workflows/ci.yml`.
- **A geração de rascunho por IA quase nunca é invocada.** Onboarding (`OnboardingPage.tsx:191`), Stories
  (`StoriesPage.tsx:233`) usam o motor **determinístico offline**. Só o Calendário liga a IA por omissão
  (`CalendarPage.tsx:63,327`), e cai em template local quando falha.
- **O `ai-gateway` não injeta dados do utilizador/workspace no prompt.** `variables` é um `z.record(z.string())` livre enviado
  pelo cliente (`packages/ai-gateway/src/bridgeSchema.ts:22`); a Edge Function não lê `profile_snapshot`, nem `voice`, nem
  `workspaces.voice` para o prompt. O system prompt **diz** "tom definido pelo utilizador"
  (`packages/ai-gateway/src/prompts.ts:19`) mas o tom nunca chega ao modelo.
- **O Chat do Concierge é 100% fixo** — declarado no próprio código (`ConciergePage.tsx:707-716`, `:995-1001`).
- **Vários números de Analytics são constantes hardcoded** — ex.: "Relação Impressão / Visita 5.4%" e "Melhor Janela de
  Publicação Terça & Quinta 08:30–10:00" (`AnalyticsPage.tsx:644`, `:655-656`); `hookScore` fixo em `CalendarPage.tsx:168,192,202,212,372`.
- **A maturidade/analytics é calculada localmente** sobre um `MemoryStore` em RAM (`store.ts:1057-1067`), não por RPC nem por
  ingestão da API do LinkedIn. Impressões são sempre `0` no registo manual do Dashboard (`DashboardPage.tsx:75`).
- **`profile_snapshot` é um dump normalizado mas estreito**: 6 campos de identidade OIDC. Sem headline, experiências,
  ligações ou métricas — indisponíveis por desenho, não por bug.
- **Não existe memória/preferências persistentes de conteúdo.** Sem embeddings, sem eventos de escolha/rejeição, sem tabela de
  preferências. `voice` é **local** (`store.ts:605`).

**Principais riscos:**

1. `PublishDialog` em modo demo chama `onPublished(item.id)` (`PublishDialog.tsx:45`) — permite marcar como "publicado" algo que
   nunca saiu para o LinkedIn, poluindo contadores e `publishedPosts`.
2. O ciclo de publicação corre no cliente com idempotência em memória do processo (`scheduler.ts:37-40`); não há lock na BD no
   caminho de publicação individual, logo duas instâncias da app podem publicar a mesma entrada.
3. `linkedin-publish` aceita `text` arbitrário e **não** valida que o conteúdo está `approved` nem que pertence a um
   `content_items` daquele workspace (`linkedin-publish/index.ts:55,61-63,133-140`).
4. `calendar_entries.content_item_id` **não tem foreign key** (`20260107000000_remaining_entities.sql:20`), e
   `content_items.story_bank_item_id` é sempre gravado `null` pelo gerador local
   (`packages/content-engine/src/generate.ts:296`) — a rastreabilidade história→post está partida na prática.
5. Copy de UI que promete mais do que existe (secção Divergências): `README.md:105`, `ProgressPage.tsx:1080`,
   `AnalyticsPage.tsx:206`, `ConciergePage.tsx:758`.
6. `docs/linkedin-matriz-campos-escopos.md:18` afirma "sem refresh automático de token" — o código contradiz isso.

**Itens que precisam de validação em runtime:**

> **Atualização de 2026-09-17 (pós-auditoria).** Os dois primeiros pontos foram verificados por sonda
> read-only e **resolvidos**: as **23 tabelas do schema `public` existem e estão expostas** via
> PostgREST (22 com `200`; `workspace_members` com `42703`, o que confirma a sua forma), o provider
> `linkedin_oidc` está **ativo**, e as 4 Edge Functions estão **deployed**. A hipótese de que "o remoto
> pode não ter as tabelas" era **falsa**. Detalhe e método:
> `docs/research/verificacao-remoto-passo-0-2026-09-17.md`.
>
> Nota de honestidade metodológica: uma primeira sonda nesta data concluiu o contrário (schema vazio)
> por um bug de interpolação no próprio comando — o nome da tabela não era enviado no URL, e o
> `PGRST205` resultante foi mal interpretado como ausência de tabela. O erro está documentado no
> ficheiro acima, com a causa raiz.

- ~~Aplicação das 32 migrations e deploy das 4 Edge Functions no projeto remoto~~ → **verificado: as 23
  tabelas existem; as 4 funções estão deployed**. O que continua por confirmar é a versão de cada
  função e as suas env vars.
- ~~`docs/issue-tracker.md:400` ("22/22 tabelas") vs 32 migrations~~ → **reconciliado**: os 32 ficheiros
  de migration produzem 23 tabelas porque 9 não criam tabelas (colunas, policies, funções RLS, helpers
  de Vault, índices).
- Um ciclo OAuth real de ponta a ponta (autorizar → callback → `/v2/userinfo` → publicação com
  `x-restli-id` real). **Continua não confirmado em runtime.**
- Um primeiro `INSERT` real em `ai_runs` com operação `generate_headline` (caminho do fix
  `20260912000000`). **Continua não confirmado em runtime.**
- **Comparação repo↔remoto feita depois desta auditoria: correspondência exata.** O esquema remoto
  bate com o que as 32 migrations produzem (23 tabelas, mesmas colunas e tipos). *(Uma nota anterior
  neste ficheiro afirmava uma divergência em `story_suggestions.idempotency_key`; era falso — a coluna
  está declarada em `20260102000000_story_bank_items.sql:34`, e o erro veio de ler o ficheiro só em
  parte.)*

---

## Matriz de respostas

| # | Pergunta | Resposta curta | Estado | Evidência principal | Confiança |
|---|---|---|---|---|---|
| 1 | Publicação direta no LinkedIn | Sim: existe via API oficial, server-side, com gate de confirmação; mas o agendamento depende do app aberto | Confirmado no código | `supabase/functions/linkedin-publish/index.ts:133-141`; `packages/linkedin/src/client.ts:129-152`; `App.tsx:218` | Alta |
| 2 | Login/cadastro e LinkedIn OAuth | Dois fluxos distintos. OIDC userinfo devolve `sub, name, picture, email, locale, email_verified`. Sem headline/experiências/ligações/métricas | Confirmado no código (fluxo real **não confirmado em runtime**) | `apps/desktop/src/lib/authService.ts:204-210`; `apps/desktop/src/lib/linkedinConnect.ts:49-55`; `supabase/functions/linkedin-oauth-callback/index.ts:227-246` | Alta no código / Média no runtime |
| 3 | `profile_snapshot` | Estrutura parcialmente normalizada: 6 campos de identidade OIDC + `source`/`fetchedAt` num único `jsonb` | Confirmado no código | `20260914000000_linkedin_profile_snapshot.sql:14-16`; `linkedin-oauth-callback/index.ts:233-242` | Alta |
| 4 | CRM de contactos | UI é tabela plana (Nome/Empresa/Função/Tags/Prioridade) + sugestão offline. Schema **tem** tier, connection_phase, last_dm_at, comment_activity_started_at — não usados na UI | Parcialmente implementado | `ContactsPage.tsx:38-56`; `20260830143654_contact_tier_phase.sql:9-14`; `packages/analytics/src/analytics.ts:233-235` | Alta |
| 5 | Dashboard e Analytics | Nenhuma ligação real a dados LinkedIn. Agregação local sobre MemoryStore + entradas manuais; vários cards hardcoded | Mock/fixture + calculado localmente | `packages/analytics/src/analytics.ts:159-238`; `AnalyticsPage.tsx:644,655-656`; `DashboardPage.tsx:62-80` | Alta |
| 6 | Memória e preferências de conteúdo | Não existe mecanismo persistente. Geração é **stateless** quanto a preferências; `voice` é local | Não encontrado | `packages/ai-gateway/src/prompts.ts:59-74`; `store.ts:605`; grep de `embedding`/`feedback` sem resultados | Alta |
| 7 | Story Bank ↔ Calendário | Parcialmente ligados: FK existe na BD, mas o FK é gravado `null`; ligação real é calendário→conteúdo, não história→conteúdo | Parcialmente implementado | `packages/content-engine/src/generate.ts:296`; `StoriesPage.tsx:233-249`; `CalendarPage.tsx:343-358` | Alta |
| 8 | Media e identidade visual | Sem identidade visual persistida. `media_items` guarda ficheiros, não estilo. Nenhum prompt de geração visual | Não encontrado | `20260905000000_media_items.sql:10-22`; `MediaPage.tsx:14-23`; grep de `paleta`/`style` sem schema | Alta |
| 9 | Motor de geração de conteúdo | Motor real existe (ai-gateway + Groq/OpenAI) e há motor determinístico local; a ligação à UI é parcial e há fallback silencioso | Parcialmente implementado | `supabase/functions/ai-gateway/index.ts:204-245`; `generateAi.ts:44-140`; `generateArchitect.ts:42-108` | Alta |
| 10 | Personalização no ai-gateway | Prompt **parametrizado pelo cliente e fixo no servidor**: nada de perfil/identidade/objetivos/Story Bank é lido no servidor | Confirmado no código | `packages/ai-gateway/src/prompts.ts:184-190`; `ai-gateway/index.ts:118-149,176-181` | Alta |

---

## Respostas detalhadas

### 1. Publicação direta no LinkedIn

**Resposta objetiva.** Sim, existe fluxo de publicação direta com API oficial e scope `w_member_social`. O renderer chama a
Edge Function `linkedin-publish` com o JWT da sessão; a função valida membro do workspace, lê o token do Vault, resolve o autor
e chama `POST https://api.linkedin.com/rest/posts`. Existe confirmação humana explícita e o sucesso só é declarado com o
`x-restli-id` real. **Porém o "agendamento automático" é um timer do browser**: sem app aberta, nada é publicado.

**Fluxo encontrado.**

1. UI: `DashboardPage.tsx:734` ("Publicar") e `CalendarPage.tsx:782` ("Publicar") abrem `PublishDialog`
   (`apps/desktop/src/components/PublishDialog.tsx`).
2. `PublishDialog.handlePublish` → `publishToLinkedIn(item, true, accessToken, authorUrn)`
   (`PublishDialog.tsx:42`).
3. `publishService.publishToLinkedIn` faz `POST ${VITE_SUPABASE_URL}/functions/v1/linkedin-publish` com
   `{ workspaceId, text, authorUrn }` e `Authorization: Bearer <JWT Supabase>` (`publishService.ts:56-63`).
4. `linkedin-publish` valida JWT (`index.ts:48-52`), exige `workspaceId`+`text` (`:61-63`), verifica
   `rpc("is_workspace_member", { ws })` (`:71-72`), exige `integration_connections.status === "connected"` com `token_ref`
   (`:75-83`), obtém token do Vault via `rpc("get_vault_secret", { secret_name: \`linkedin_token_${workspaceId}\` })`
   (`:108-115`) ou faz refresh (`:92-106`, `:158-238`).
5. `createPost(...)` (`packages/linkedin/src/client.ts:109-153`) envia `POST https://api.linkedin.com/rest/posts`
   (`client.ts:9`, `:129`) com header `LinkedIn-Version: 202401` (`client.ts:134`, `linkedin-publish/index.ts:27`).
6. Sucesso só com `x-restli-id` presente (`client.ts:150-151`).

**Agendamento e queue.**

- Timer no cliente: `App.tsx:203-223` — `setInterval(() => void run(), 60_000)`; corre apenas com `user` e `workspace`
  (`App.tsx:204`).
- `runPublishCycle` (`scheduler.ts:133-190`): lock global de módulo (`scheduler.ts:37`), `Set` de in-progress em memória
  (`scheduler.ts:40`), `BATCH_SIZE = 50` (`scheduler.ts:34`), `Promise.allSettled` (`scheduler.ts:162`).
- `findDueEntries` exige `status === "scheduled"` **e** `contentItemId !== null` **e** `scheduledFor <= now`
  (`scheduler.ts:46-50`).
- Estado de resultado persistido em `calendar_entries.published_at` e `calendar_entries.publish_error`
  (`20260904000000_scheduled_publish.sql:11-19`), índice `calendar_entries_due_idx`.
- **Não encontrado no código/configuração inspecionada:** qualquer cron/agendador server-side. `vercel.json` só tem `rewrites` e
  `headers`; `.github/workflows/ci.yml` é o único workflow.

**Scopes e endpoints oficiais.** Scope efetivo para publicar: `w_member_social` (literal em
`linkedinConnect.ts:52` e `:87`). Endpoint: `POST https://api.linkedin.com/rest/posts`; autor resolvido por
`GET https://api.linkedin.com/v2/userinfo` (`client.ts:10`, `getMe` em `client.ts:62-90`).

**Fronteira de token.** Vault com nomes `linkedin_token_<workspace_id>` e `linkedin_refresh_token_<workspace_id>`
(`linkedin-oauth-callback/index.ts:109`, `:122`; `linkedin-publish/index.ts:109`, `:165`). Na tabela só fica `token_ref`
(`linkedin-oauth-callback/index.ts:144`). O renderer nunca recebe o token — confirmado pela ausência de qualquer leitura de
`token_ref`/segredo no cliente (`store.ts:1604` seleciona `token_ref` mas só o expõe como `tokenRef` no objeto de domínio).

**Estados de aprovação humana.**

- Gate real: `createPost` lança se `confirmed !== true` (`client.ts:110-112`); `publishToLinkedIn` devolve erro se
  `confirmed` for falso (`publishService.ts:40-42`); o diálogo exige um checkbox (`PublishDialog.tsx:31`).
- **Lacuna:** o servidor aceita `confirmed: true` fixo (`linkedin-publish/index.ts:138`) e não verifica o `status` do
  `content_items` correspondente. Não existe verificação de role (`owner`/`approver`) no caminho de publicação; o papel
  `approver` existe só no schema (`base_workspaces.sql:30`).

**Queue, logs e testes.**

- Não há tabela de fila dedicada; a fila é `calendar_entries` com `status='scheduled'` + `publish_error`.
- `publishService.test.ts` cobre o contrato do cliente (URL/headers/body) com `fetch` mockado
  (`publishService.test.ts:68-115`); `scheduler.test.ts` cobre o ciclo com store em memória. **Ambos são mockados** — nenhum
  teste toca a API do LinkedIn.
- `linkedin-publish` não escreve log de auditoria na BD; erros do provedor vão só para `console.error`
  (`linkedin-publish/index.ts:146`) e a mensagem ao cliente é genérica (`:147`).

**Riscos e lacunas.** (a) Falso-positivo de publicação em demo (`PublishDialog.tsx:45`); (b) idempotência só em memória
(`scheduler.ts:40`) + ausência de lock na BD; (c) `text` não validado contra `content_items`; (d) agendamento morre com o app;
(e) `visibility` default `"PUBLIC"` no cliente (`client.ts:120`) — sem controlo de visibilidade na UI.

**Como validar em runtime.** (1) Aplicar as 32 migrations e fazer deploy das 4 funções no projeto remoto; (2) ligar uma conta
de teste e publicar um post, confirmando o `x-restli-id` e a coluna `calendar_entries.published_at`; (3) fechar o app com uma
entrada devida e verificar que **nada** é publicado (prova de que não há scheduler server-side).

---

### 2. Login/cadastro e LinkedIn OAuth

**Resposta objetiva.** Há **dois fluxos distintos** e ambos existem no código.

**Fluxo A — login/registo (Supabase Auth).**

- `signInWithLinkedIn()` usa `provider: "linkedin_oidc"` com `scopes: "openid profile email w_member_social"`
  (`authService.ts:204-210`).
- Existe fallback legacy para `provider: "linkedin"` com `scopes: "r_liteprofile r_emailaddress w_member_social"`
  (`authService.ts:216-223`) — **escopos obsoletos** que só são usados se o provider OIDC não estiver ativo.
- `redirectTo = origin + pathname` (`authService.ts:200-202`); `handleOAuthCallback` aceita marcadores implícitos e PKCE
  (`authService.ts:250-255`).
- Modo demo devolve identidade fabricada (`authService.ts:181-193`) — **é mock explícito**, com `user.demo: true`.
- **Não confirmado em runtime:** que o provider `linkedin_oidc` esteja ativo no painel Supabase; que escopos como
  `w_member_social` sejam efetivamente concedidos no fluxo de Auth.

**Fluxo B — conexão para publicar (OAuth próprio).**

- Scopes: `["w_member_social", "openid", "profile", "email"]` (`linkedinConnect.ts:52` e default em `:87`).
- `buildAuthorizeUrl` monta `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`, `code_challenge`,
  `code_challenge_method=S256` (`packages/linkedin/src/oauth.ts:32-43`).
- `generatePkcePair` gera verifier de 32 bytes e challenge S256 (`oauth.ts:25-29`, `:87-97`).
- `state = crypto.randomUUID()` no cliente (`linkedinConnect.ts:46`); `persistOAuthStateBeforeRedirect` grava
  `status='pending'`, `oauth_state`, `code_verifier`, `scopes`, `token_ref=null` (`linkedinConnect.ts:102-136`).
- Callback: `linkedin-oauth-callback` procura a linha por `oauth_state` (`index.ts:72-76`), recusa se já existe `token_ref`
  (`:78-81`), troca código por token com `code_verifier` **server-side** (`:84-95`).
- `redirect_uri = ${SUPABASE_URL}/functions/v1/linkedin-oauth-callback` (`linkedin-oauth-callback/index.ts:26`,
  `linkedinConnect.ts:39`).
- **Não existe PKCE no Fluxo A** (delegado ao Supabase) e **não existe PKCE `plain`** em lado nenhum — só S256.

**Campos efetivamente pedidos e recebidos.**

`getMe` mapeia `sub`, `name`, `email`, `picture`, `locale`, `emailVerified` de `GET https://api.linkedin.com/v2/userinfo`
(`packages/linkedin/src/client.ts:74-89`). `fetchProfileSnapshot` acrescenta `source: "linkedin_oidc_userinfo"` e
`fetchedAt` (`linkedin-oauth-callback/index.ts:233-242`).

| Campo | Pedido? | Recebido/mapeado? | Persistido? | Mostrado na UI? |
|---|---|---|---|---|
| Identidade (`sub`) | Sim (`openid`) | Sim (`client.ts:83`) | Sim (`profile_snapshot.sub`) | Só via `urn:li:person:<sub>` resolvido server-side (`linkedin-publish/index.ts:121-122`) |
| Nome | Sim (`profile`) | Sim (`client.ts:84`) | Sim | Sim (`SettingsPage.tsx:443`) |
| Foto | Sim (`profile`) | Sim (`client.ts:86`) | Sim | Sim (`SettingsPage.tsx:426-430`) |
| E-mail | Sim (`email`) | Sim (`client.ts:85`) | Sim | Sim (`SettingsPage.tsx:450`) |
| Locale | Sim (OIDC) | Sim (`client.ts:87`) | Sim, mas **não exibido** | Não encontrado uso na UI |
| `email_verified` | Sim (OIDC) | Sim (`client.ts:88`) | Sim, não exibido | Não encontrado |
| Headline | Não | Não | Não | Não — `indisponível` |
| Sobre / experiências / skills | Não | Não | Não | Não |
| Ligações (1st-degree) | Não | Não — sem endpoint público | Não | Não |
| Métricas (impressões/likes) | Não | Não (`r_organization_social` é de organizações) | Não | Não |
| SSI | Não (nunca exposto por API) | Não | Não | Exibido como **autorreportado** (`ProgressPage.tsx:186-189`, `maturity_snapshots.self_reported_ssi`) |

**Divergência interna ao próprio código:** `SettingsPage.tsx:503-533` mostra três *tiles* de permissões com check verde
("Read Profile & Bio · openid, profile", "Post Articles & Shares · w_member_social", "Member Email · email") com ícone de
sucesso condicionado apenas a `isConnected` (`:506`, `:519`, `:532`) — **não** aos scopes realmente gravados em
`integration_connections.scopes`.

**Como validar em runtime.** Um ciclo OAuth real com uma conta de dev; verificar em `integration_connections` os valores de
`scopes`, `profile_snapshot` e `snapshot_synced_at`; confirmar no portal LinkedIn quais produtos estão aprovados para o app
(necessário para as linhas ⚠️ de `docs/linkedin-matriz-campos-escopos.md`).

---

### 3. profile_snapshot

**Classificação: "estrutura parcialmente normalizada"** (não é dump bruto; não são colunas próprias).

**Schema.**

```sql
alter table public.integration_connections
  add column if not exists profile_snapshot jsonb,
  add column if not exists snapshot_synced_at timestamptz;
```
(`supabase/migrations/20260914000000_linkedin_profile_snapshot.sql:14-16`)

- Não há `NOT NULL`, não há `CHECK` sobre a forma, não há índice sobre o `jsonb`.
- Comentários de coluna documentam a origem OIDC e o propósito de `snapshot_synced_at` (`:18-21`).
- **RLS não foi alterada por esta migration** — herda as políticas de `integration_connections`
  (`20260107000000_remaining_entities.sql:146-160`): `select`/`insert`/`update` para `authenticated` com
  `public.is_workspace_member(workspace_id)`. **Não existe policy de `DELETE`** para esta tabela.

**Estrutura do JSON (na escrita).** `{ sub, name, picture?, email?, locale?, emailVerified?, source: "linkedin_oidc_userinfo",
fetchedAt }` (`linkedin-oauth-callback/index.ts:233-242`, com omissão de chaves `undefined`).

**Criação/atualização.**

- Único ponto de escrita: `linkedin-oauth-callback` após a troca de código, num `.update({...})` que só inclui as chaves quando
  `snapshot !== null` (`linkedin-oauth-callback/index.ts:150-152`) — desenho explícito para não apagar o último snapshot bom
  numa reconexão degradada (comentário em `:134-137`).
- Falha de `/v2/userinfo` ⇒ `null` e a ligação mantém-se (`:243-246`).
- Escrita feita com `service_role` (`:28`) — **bypassa RLS** por desenho.
- **Não confirmado em runtime:** que o update com `profile_snapshot` seja aceite no projeto remoto (depende da migration
  aplicada).

**Origem dos dados.** `GET https://api.linkedin.com/v2/userinfo` (produto oficial "Sign In with LinkedIn using OpenID Connect"),
com o token recém-trocado, server-side (`linkedin-oauth-callback/index.ts:227-232`).

**Relações.** Está em `integration_connections` (logo ligado por `workspace_id`, com `provider='linkedin'`), **não** a
`user_id` nem a `auth.users`. `integration_connections` referencia `workspaces(id)` (`20260107000000_remaining_entities.sql:129-146`).

**Consumo na UI.**

- Leitura: `store.getLinkedInConnection` seleciona explicitamente `profile_snapshot, snapshot_synced_at`
  (`store.ts:1604`) e valida contra `LinkedInProfileSnapshotSchema` (`.safeParse`) antes de atravessar a fronteira
  (`store.ts:1621-1633`); JSONB malformado ⇒ `null` + `console.warn` (`:1626-1630`).
- Exibição: avatar, nome, e-mail e linha de proveniência com data
  (`SettingsPage.tsx:426-430`, `:443`, `:450`, `:455-461`).
- **Fallback para memória local desatualizada:** se a leitura cloud falhar, o método volta ao `Map` em memória e apenas avisa
  (`store.ts:1642-1651`) — fonte potencial de dado obsoleto mostrado como atual.

**Risco de dados desatualizados.**

- `snapshot_synced_at` existe exatamente para distinguir "antigo" de "desconhecido" (comentário na migration `:20-21`) e a UI
  mostra a data.
- **Não existe política de expiração/TTL** nem job de resync: o snapshot é atualizado só numa nova conexão/reconexão OAuth.
  Uma reconexão que corra bem atualiza; nada mais o atualiza.

**Risco de outro tenant.** As políticas de `integration_connections` filtram por `is_workspace_member(workspace_id)`
(`20260107000000_remaining_entities.sql:148-160`), e `is_workspace_member` é `security definer` com
`search_path = public` (`base_workspaces.sql:42-54`), o que é o padrão correto. Atenção a um detalhe concreto na Edge Function
de callback: a procura é `.eq("oauth_state", state).maybeSingle()` **sem filtro de workspace nem de utilizador**
(`linkedin-oauth-callback/index.ts:72-76`) e a função é pública (`config.toml:415-416`, `verify_jwt = false`). A proteção é o
`state` (UUIDv4) ser imprevisível e de uso único (`token_ref` nulo exigido, `:78`), mas **não há ligação ao utilizador
autenticado** neste callback nem verificação de expiração do `state`. Não observei exploração possível sem conhecimento do
`state`; registo o mecanismo como lacuna de desenho, não como vulnerabilidade demonstrada.

---

### 4. CRM de contactos

**Resposta objetiva.** O **schema** é mais rico do que a UI. A UI (`ContactsPage`, 162 linhas) é praticamente uma tabela plana
com Nome, Empresa, Função, Tags e Prioridade, mais uma "próxima ação" calculada offline. **Tier, fase da relação, histórico de
interações, cadência e tarefas de follow-up não existem na UI.**

**Schema real.**

- Base: `contacts` com `id, workspace_id, name, company, role, linkedin_url, email, tags text[], notes, last_interaction_at,
  created_at, updated_at` (`20260107000000_remaining_entities.sql:49-62`).
- `tier integer not null default 2` + `connection_phase text not null default 'observing'` com CHECK
  `('observing','commenting','connect_requested','connected','relationship')` + `last_dm_at` +
  `comment_activity_started_at` (`20260830143654_contact_tier_phase.sql:9-14`).
- `contacts.tier` ganhou CHECK 1..5 (`20260901000000_security_hardening.sql:91-93`).
- `priority` foi alinhado ao domínio: `('high','medium','low')`, default `'medium'`
  (`20260907000000_contacts_priority_align_domain.sql:25-31`).
- `linkedin_ssi_relevance integer` 0..100 (`20260831000002_contacts_linkedin_ssi.sql:9-10`).
- RLS: 4 policies por `is_workspace_member(workspace_id)` (`20260107000000_remaining_entities.sql:66-82`).

**O que a UI realmente faz.**

- Formulário com 5 campos: `name`, `company`, `role`, `tags`, `priority` (`ContactsPage.tsx:27-31`, `:71-113`).
- `upsertContact` grava `lastInteractionAt: null` (`ContactsPage.tsx:48`) — **nunca é atualizado depois**.
- Lista mostra nome, `company · role`, badge de prioridade, tags e `suggestNextAction(c)` (`ContactsPage.tsx:127-149`).
- `suggestNextAction` vem de `lib/networkingSuggestions.ts` e é calculada **offline** (rótulo explícito "· offline",
  `ContactsPage.tsx:148`).
- Remoção apenas (`handleRemove`, `ContactsPage.tsx:58-61`). **Não há** edição de tier/fase, nem timeline, nem tarefas.

**Consumo real de tier/fase (parcial).** `packages/analytics/src/analytics.ts:233-235` conta `connectedContacts` por
`c.connectionPhase === "connected" || "relationship"` — é o único consumidor que encontrei além do schema. `ContactsAnalytics`
declara `byTier` e `byPhase` (`packages/analytics/src/types.ts:57-61`), mas `computeContactsAnalytics` está em
`analytics.ts:259` — **não confirmei renderização na UI**; a contagem de conexões (`connectedContacts`) alimenta a métrica do
Dashboard.

**Mock vs persistência real.** Não há dados mock em `ContactsPage`: os contactos vêm de `store.listContacts(ws.id)`
(`ContactsPage.tsx:35`), que lê o `MemoryStore` hidratado da cloud. O `contact` está no mapa de sincronização
(`packages/sync/src/map.ts:16`) e o histórico (issue-tracker, linha 265) indica que o desalinhamento de `priority` foi corrigido
pelas migrations `20260906500000`/`20260907000000`.

**Lacunas.** Sem histórico de interações (só `last_interaction_at`, nunca escrito pela UI), sem cadência/sequência, sem
tarefas de follow-up, sem UI para tier/fase, sem ingestão de contactos do LinkedIn (impossível: sem endpoint público).

---

### 5. Dashboard e Analytics

**Resposta objetiva.** **Nenhum** dos dois tem ligação a dados LinkedIn. A agregação é feita localmente em TypeScript sobre o
`MemoryStore` (RAM, hidratado da cloud no arranque) e alimentada por input manual do utilizador. Vários cartões são
constantes fixas.

**Fluxo.** `AnalyticsPage.tsx:91-93` → `store.getAnalytics(ws.id, days)` + `listContent` + `listEngagements`;
`store.getAnalytics` (`store.ts:1057-1067`) filtra os `Map`s internos e chama
`computeWorkspaceAnalytics` (`packages/analytics/src/analytics.ts:338`). `computeMetrics` (`analytics.ts:159-238`) calcula:
`publishedPosts` por `status === "published"`, `avgEngagementRate` a partir de engagements, `totalAiTokens` somando
`inputTokens + outputTokens` dos `aiRuns`, variações período-atual-vs-anterior.

**Classificação por indicador.**

| Indicador | Onde | Fonte | Classificação |
|---|---|---|---|
| Total/published/pending posts | `analytics.ts:162-165` | `content_items` do store | Calculado localmente sobre dado persistido |
| Impressões totais | `analytics.ts:174` | `post_engagements.impressions` | Calculado localmente; **input manual e sempre `0`** (`DashboardPage.tsx:75`) |
| Engagements (likes+comments+shares) | `analytics.ts:175` | `post_engagements` | Calculado localmente; input manual (`DashboardPage.tsx:62-80`) |
| Taxa média de engagement | `analytics.ts:176-181` | derivada | Calculado localmente |
| Contactos / conectados | `analytics.ts:232-235` | `contacts` | Calculado localmente |
| Leads e taxa de conversão | `analytics.ts:183-185` | `leads` | Calculado localmente sobre dado persistido |
| Tokens de IA | `analytics.ts:187` | `ai_runs` | Real mas parcial: só conta runs com sucesso registado; inclui runs locais de mock? Não — `ai_runs` do store |
| Taxa de sucesso IA | `analytics.ts:188-189` | `ai_runs` | Calculado localmente |
| Séries temporais | `analytics.ts:304-336` | derivadas | Calculado localmente |
| "Relação Impressão / Visita 5.4%" | `AnalyticsPage.tsx:644` | — | **Mock/fixture: constante hardcoded** |
| "Melhor Janela de Publicação Terça & Quinta 08:30–10:00" | `AnalyticsPage.tsx:655-656` | — | **Mock/fixture: constante hardcoded** |
| "Hook: 92/100" no cartão do post | `CalendarPage.tsx:168,192,202,212,372`, `:695`, `:831` | — | **Mock/fixture: literal no código** |
| "Score Viral" | `ConciergePage.tsx:570` | `conciergeFlow.ts:162` (motor determinístico) | Real mas **só em memória de sessão**; nunca persistido (não existe campo em `ContentItem`) |
| Audit de perfil | `store.auditProfile` / `ai_runs.operation='audit_profile'` | IA (operação existe em `prompts.ts:53-58`) | Parcialmente ligado; **não confirmado em runtime** |
| Exportar Relatório (PDF/JSON) | `AnalyticsPage.tsx:206` | — | **Não encontrado**: apenas `toast.info("A exportar relatório executivo em PDF/JSON...")` |
| "Coleção de métricas do LinkedIn" | `linkedin-matriz-campos-escopos.md:34` | — | Não existe ingestão |

**Tratamento de "dados indisponíveis".**

- Bom: `AnalyticsPage.tsx:42-46` — `formatMetric` devolve `"indisponível"` em vez de número inventado; `:708-712` documenta
  que sem registo manual o número é desconhecido; `ConciergePage.tsx:570` mostra `indisponível` quando `viralScore === null`.
- Mau: os três cartões de resumo em `AnalyticsPage.tsx:637-670` misturam métricas reais (leads) com constantes, sem rótulo de
  fixture — ao contrário do padrão `FIXTURE-01` usado noutros pontos.

**Ingestão real de LinkedIn.** **Não encontrado no código/configuração inspecionada:** qualquer chamada a
`socialActions`, `organizationalEntityShareStatistics`, `networkSizes` ou similar. O único tráfego LinkedIn de saída no repo é
`/rest/posts` e `/v2/userinfo` (`packages/linkedin/src/client.ts:9-10`) e o `accessToken` OAuth
(`linkedin-oauth-callback/index.ts:84`).

---

### 6. Memória e preferências de conteúdo

**Resposta objetiva.** **Geração stateless** quanto a preferências do utilizador. Não existe mecanismo persistente que aprenda
escolhas, tom, temas ou formatos ao longo do tempo.

**O que existe (e não é memória de preferências):**

- `keyword_profiles` com `priority_keywords` (`20260104000000_keyword_profiles.sql:10`) — configuração explícita, não aprendida.
- `redaction_rules` (`20260103000000_redaction_rules.sql:7`) — regras declaradas.
- `reference_documents` (`20260105000000_reference_documents.sql:7`) — documentos de contexto carregados à mão.
- `maturity_snapshots` com `self_reported_ssi` (`20260109000000_maturity_snapshots.sql:20-21`) — histórico de maturidade, não de
  preferências de conteúdo.
- `voice` (tom, audiência, idioma, volume, `preferredHook`, `offLimitsTopics`) — **não sincroniza**: `store.ts:605` comenta
  explicitamente "voice contínua local".
- `content_versions` e `content_gate_results` (`20260106000000_content_and_gate.sql:38,57`) — versões e resultados de gate; não
  são eventos de escolha/rejeição.

**Busca por mecanismos de aprendizagem.** `grep` por `feedback|embedding|vector|preference|memory` em `supabase/**` produziu
apenas referências a `content_item_id`/`story_bank_item_id` — **sem tabela de embeddings, sem coluna vetorial, sem tabela de
preferências, sem tabela de eventos de escolha**. No cliente, `grep` por `feedback` devolve apenas comentários e uma string de
texto de UI (`ConciergePage.tsx:268`, `ArchitectPage.tsx:70`, `App.authEvents.test.tsx:3`). Os prompts das operações de
networking declaram uma variável `feedback` ("Feedback de correção") em
`packages/ai-gateway/src/prompts.ts:104,113,122,131,139`, mas **nenhum ponto do cliente a preenche** — não encontrei caller que
envie essa chave.

**Estado persistente no cliente.** Único `persist` de Zustand: `apps/desktop/src/stores/onboarding.ts:115` (com
`createJSONStorage`, storage por utilizador, `:231`). `localStorage` guarda apenas sessão e workspace
(`appState.ts:69,87` — chaves `ghost.session` e `ghost.workspace`). O resto vive no `MemoryStore` em RAM.

**Histórico de conteúdo.** `content_items` + `content_versions` persistem versões, mas nada é lido de volta para condicionar a
geração (o único input de geração são `topic`, `story`, `keywords`, `redaction` — `generateAi.ts:67-72`).

**Classificação:** geração **stateless** (sem preferências); personalizada apenas por parâmetros explícitos da sessão
(tópico/história/keywords/regras); nunca personalizada por histórico.

---

### 7. Banco de histórias e Calendário editorial

**Resposta objetiva.** **Parcialmente ligados.** Existe um FK no schema, mas o gerador grava-o sempre `null`, e as ações da UI
não o preenchem. A ligação real que funciona é calendário→conteúdo, não história→conteúdo.

**Schema.**

- `content_items.story_bank_item_id uuid references public.story_bank_items (id) on delete set null`
  (`20260106000000_content_and_gate.sql:22`) — **existe**.
- `calendar_entries.content_item_id uuid` — **sem FK** (`20260107000000_remaining_entities.sql:20`).
- `story_suggestions.story_bank_item_id` com FK + cascade (`20260102000000_story_bank_items.sql:33`).
- `calendar_entries` tem `week_key`, `scheduled_for`, `status ('draft','scheduled','published','skipped')` e
  `published_at`/`publish_error` (`20260107000000_remaining_entities.sql:12-23`, `20260904000000_scheduled_publish.sql:11-16`).

**Caminhos reais.**

- **História → rascunho (manual, sem IA):** `StoriesPage.handleTransformToDraft` (`StoriesPage.tsx:226-261`) chama
  `generateFirstDraft({ workspaceId, story: {...}, keywords, voice, redactionRules })` (`:233-245`) e depois
  `saveDraft` + `registerStoryUse(story.id)` (`:248-249`). Note-se: `generateFirstDraft` **não recebe o ID da história** e
  grava `storyBankItemId: null` no item (`packages/content-engine/src/generate.ts:296`). O contador `reuseCount` da história é
  incrementado, mas **nenhum `content_item` aponta para a história**.
- **Calendário → rascunho (com IA por omissão):** `CalendarPage.handleGenerateTopic(topic, storyId)`
  (`CalendarPage.tsx:309-341`): resolve a história por ID (`:315`), usa `generateDraftWithAI` se `useAI`
  (`:327-328`, `useAI` default `true` em `:63`), guarda o draft (`:343`) e, se o gate aprovar, cria a entrada com
  `contentItemId: saved.item.id` (`:348-358`).
- **Publicação:** `scheduler.findDueEntries` exige `contentItemId !== null` (`scheduler.ts:48`) — logo uma entrada só é
  publicável se tiver conteúdo associado; conteúdo sem entrada nunca é publicado pelo ciclo.
- **registerStoryUse** existe em `store.ts` (chamado em `StoriesPage.tsx:249`, `ConciergePage.tsx:532`) e incrementa a
  reutilização — é a única "pipeline" entre os dois módulos, e é unidirecional (história → contador).

**Pipeline automático.** **Não encontrado no código/configuração inspecionada:** nenhum job que leia histórias não usadas e crie
entradas de calendário. `suggestLeastUsedStory` (`StoriesPage.tsx:116`) e `suggestCalendarTopics`
(`CalendarPage.tsx:4`) são sugestões invocadas por ação do utilizador.

**Testes.** `ConciergePage.test.tsx:213-241` cobre o caminho pacote→conteúdo→calendário com store em memória (mockado).

**Classificação final: parcialmente ligados** — FK declarado mas nunca preenchido pelo gerador; associação
calendário↔conteúdo funciona e é o que sustenta o agendamento.

---

### 8. Media e identidade visual

**Resposta objetiva.** **Não existe identidade visual persistida** por utilizador ou workspace. O módulo Media é um registo de
ficheiros; não guarda paleta, estilo, tom visual, ícones nem preferências de design. Cada geração parte do zero.

**Schema.** `media_items`: `id, workspace_id, kind ('avatar'|'post_image'|'comprovativo'|'other'), mime, original_name, size,
local_path, remote_url, created_at, updated_at` (`20260905000000_media_items.sql:10-22`) — **nenhuma coluna de estilo, paleta ou
preferência**. RLS por `is_workspace_member(workspace_id)` (`:28-42`). `post_media` é a junção post↔media com posição
(`20260915170000_post_media.sql:19-38`).

**Storage.** Bucket privado `media` (`apps/desktop/src/lib/mediaStorage.ts:16`), caminho `<workspaceId>/<mediaItemId>.<ext>`
(`:31-34`), upload direto do `File` (`:37-46`), preview por `createSignedUrls` de 120s (`:63-75`). Políticas na migration
`20260915160000_media_storage_bucket.sql` (permissivas de membros + `media_objects_workspace_scoped` em `:99`).
**A associação é só a `workspace_id`** — não há associação a `user_id` em `media_items`.

**UI.** `MediaPage` = upload + validação (tipos, 10 MiB, `MAX_BYTES` em `MediaPage.tsx:33`) + lista + remoção. **Nenhuma UI de
gestão de identidade visual** (paleta/estilo/tom visual).

**Zustand persist / prompts / endpoints.** `grep` por `paleta|style` não encontrou schema nem prompt; não existe nenhum
endpoint ou Edge Function de geração de imagem. O `PRD-Motor-Ghost-Profile-v1.2.md:54` exclui explicitamente geração de
imagens desta fase.

**Classificação por geração:** **parte do zero** (metadados por ficheiro, sem preferências); `media_items` em modo demo é
metadado com `localPath` opaco e não sincroniza bytes (`MediaPage.tsx:17-22`).

---

### 9. Motor de geração de conteúdo

**Resposta objetiva.** **Existe motor real** (Edge Function `ai-gateway` → Groq ou OpenAI-compatível) **e** existe um motor
determinístico local (`packages/content-engine`). A ligação à UI é **parcial**, e o fallback é silencioso do ponto de vista da
qualidade (embora rotulado na UI em alguns pontos).

**ai-gateway (real).**

- Autenticação explícita por JWT (`supabase/functions/ai-gateway/index.ts:80-89`), `verify_jwt = false` em `config.toml:418-419`.
- Rate limit em memória: 10/min e 100/dia por `userId`, não partilhado entre instâncias (`index.ts:32-58`).
- Quota **antes** do primeiro token (`index.ts:124-134`), lida de `workspaces.ai_quota_monthly_tokens/used` (colunas criadas em
  `20260908000000_workspace_quota.sql:20-24`).
- Idempotência: se existe `ai_runs` com o mesmo `idempotency_key` no workspace, devolve 409 (`index.ts:136-148`).
- Chave do provedor: `AI_PROVIDER_API_KEY` (env) → fallback Vault (`index.ts:151-161`). Modelo: `AI_MODEL` → Vault → heurística
  `gsk_` ⇒ `llama-3.3-70b-versatile`, senão `gpt-4o-mini` (`index.ts:163-172`). Base URL análoga (`:174`).
- `ai_runs` é inserido com `status:'running'` **antes** da chamada ao provedor (`index.ts:185-202`); sucesso atualiza tokens e
  `completed_at` (`:223-231`); falha marca `failed` (`:211-217`) e devolve erro genérico 502 (`:218`).
- Quota é aplicada com `service_role` (`index.ts:233-243`).

**Prompts (reais e versionados).** 14 operações em `packages/ai-gateway/src/prompts.ts:52-174`;
`PROMPT_VERSION = "1.0.0"` (`:9`), exceto `maturity_coaching` que usa `"1.1.0"` (`:86`). A versão é registada em
`ai_runs.prompt_version` (`ai-gateway/index.ts:192`).

**Content Gate.** `runGate` corre sobre o `ContentItem` e devolve `ContentGateResult`; o motor local itera até 3 vezes para
corrigir falhas de `min_keywords`, `max_hashtags`, `no_forbidden_cliches`
(`packages/content-engine/src/generate.ts:318-349`). No caminho IA o gate corre **depois** da geração, sem correção
(`generateAi.ts:98-103`, `correctionIterations: 0`).

**UI: onde a IA é realmente invocada.**

| Entrada | Caminho | Evidência |
|---|---|---|
| Onboarding | `generateFirstDraft` (determinístico) | `OnboardingPage.tsx:191` |
| Stories ("transformar em rascunho") | `generateFirstDraft` (determinístico) | `StoriesPage.tsx:233` |
| Calendário ("gerar tema") | **IA por omissão**, com fallback | `CalendarPage.tsx:63`, `:327-329` |
| Architect (headline/about/hashtags) | `generateWithAiBridge` com fallback local | `ArchitectPage.tsx:152`, `:174`; `generateArchitect.ts:73-108` |
| Concierge (pacote) | motor determinístico; **chat fixo** | `ConciergePage.tsx:707-716` |
| Concierge (chat) | **canned** | `conciergeEngine.ts:4`; `ConciergePage.tsx:995-1001` |

**Streaming.** **Não encontrado no código/configuração inspecionada:** `callProvider` faz um `fetch` normal e devolve o texto
completo (`ai-gateway/index.ts:248-277`); não há SSE/ReadableStream no caminho de geração.

**Persistência da geração.** `ai_runs` (metadados, tokens, status). O texto gerado é gravado pelo cliente em `content_items`
via `saveDraft` (`generateAi.ts:77-96`, `store.ts:859`).

**Editor TipTap.** **Não encontrado no código/configuração inspecionada.** O `PLR` lista TipTap na stack
(`docs/ghost-profile-linkedin-plr-agent-loop-v2.md:8`), mas: (a) `apps/desktop/package.json` **não** tem nenhuma dependência
`@tiptap/*`; (b) `grep` por `tiptap|ProseMirror|useEditor` em `apps/desktop/**` devolveu **zero** ocorrências. O editor de
rascunho observado é um `textarea` controlado (`ArchitectPage.tsx:773-774`, placeholder "Escreva ou edite o rascunho
executivo..."). Divergência real entre a stack documentada e as dependências instaladas.

**Mocks e fixtures (confirmados).**

- `MockProvider` é o `providerFactory` default em `generateDraftWithAI` (`generateAi.ts:48`) e em
  `runArchitectGenerator` (`generateArchitect.ts:69`) — usado quando **não** há `accessToken`.
- Fallbacks de texto local que podem chegar à UI: `fallbackHeadline`/`fallbackAbout`/`fallbackHashtags`
  (`generateArchitect.ts:42-55`), e `generateFirstDraft` (template com `source: "template_offline"`).
- O `fallbackAbout` gera texto com marcas visuais e uma frase genérica — **é conteúdo sintético apresentável como resultado
  de IA**, com `source: "deterministic"` devolvido (`generateArchitect.ts:103`).

**Classificação:** integração real disponível (Groq), **parcialmente ligada à UI** (Calendário e Architect), com geração
mockada/determinística em Onboarding, Stories e Concierge; conteúdo estático no chat do Concierge; streaming **não
encontrado**.

---

### 10. Personalização no ai-gateway

**Resposta objetiva.** **O prompt é fixo no servidor e parametrizado apenas pelo cliente.** O `ai-gateway` **não** lê
`profile_snapshot`, identidade, objetivos, audiência, tom, preferências, Story Bank nem contexto editorial. Nada disso entra no
prompt a partir do servidor.

**Construção do prompt (literal).**

- System de geração (`packages/ai-gateway/src/prompts.ts:18-21`):
  > "És o Ghost Profile, um ghostwriter especialista em LinkedIn. / Escreve em português europeu, primeira pessoa, **tom
  > definido pelo utilizador**. / Usa a estrutura: hook (primeiras duas linhas), desenvolvimento, conclusão e CTA-pergunta. /
  > Respeita obrigatoriamente as keywords fornecidas e NUNCA usa os termos proibidos."
- User de `generate_content` (`prompts.ts:63-64`):
  > `Tema: ${v.topic}\nHistória: ${v.story}\nKeywords: ${v.keywords}\nRegras de redação: ${v.redaction}\nGera o rascunho completo.`
- Montagem: `buildMessages(operation, variables)` devolve `{ system: p.system, user: p.user(variables), version }`
  (`prompts.ts:184-190`), chamada em `ai-gateway/index.ts:176-181`.

**Dados que ENTRAM no prompt (e origem).**

| Dado | Origem | Onde é montado |
|---|---|---|
| `topic` | formulário do utilizador | `generateAi.ts:68`, `CalendarPage.tsx:324` |
| `story` (título + contexto + facto) | Story Bank escolhido pelo utilizador | `generateAi.ts:52-54` |
| `keywords` | `keyword_profiles.priority_keywords` | `CalendarPage.tsx:317,321` |
| `redaction` | `redaction_rules` ativas, formatadas `proibido → substituto` | `generateAi.ts:56-59` |
| `profile` (só `audit_profile`) | texto enviado pelo cliente | `prompts.ts:57` |
| `goals` (só `concierge_package`) | texto enviado pelo cliente | `prompts.ts:82` |
| `niche`, `result`, `fullName`, `currentRole` | formulário do Architect (`ws.name` como nome) | `ArchitectPage.tsx:255` |
| `level`, `criteriaMet`, `criteriaMissing`, `checks` | cálculo local de maturidade | `maturityCoach.ts` |

**Dados que NÃO entram.** Identidade LinkedIn (não há chamada a `getMe` nem leitura de `profile_snapshot` em `ai-gateway`),
foto, e-mail, `sub`; `voice.tone`/`voice.audience`/`voice.preferredHook`/`voice.offLimitsTopics`; histórico de conteúdo
(`content_items`/`content_versions`); preferências (não existem); métricas/engagements; resultados de gates anteriores;
`reference_documents`. **Nenhuma coluna de `workspaces` além das duas de quota é lida** (`index.ts:125-129`).

Consequência concreta: o system prompt promete "tom definido pelo utilizador" e o tom **nunca** é enviado — o modelo recebe a
instrução sem o valor. Isto contradiz a copy do produto e o schema (`VoiceConfig` existe, é editável em
`SettingsPage.tsx:141-143` e guardado localmente).

**Autorização antes de usar dados.** Ordem em `ai-gateway/index.ts`: JWT obrigatório (`:80-89`) → rate limit (`:92-99`) →
validação de corpo (`:101-109`) → `is_workspace_member` com client autenticado pelo JWT do utilizador (`:113-122`) → quota
(`:124-134`) → idempotência (`:136-148`). Como o servidor **não lê dados de perfil**, não existe caminho em que um caller
obtenha dados de outro utilizador via prompt. O risco residual é o inverso: o cliente pode enviar **conteúdo arbitrário** como
`variables` (sem whitelist, `bridgeSchema.ts:22`) — não há validação de conteúdo de terceiros nem deteção de PII no servidor.

**Segredos.** `AI_PROVIDER_API_KEY` só em env/Vault, nunca devolvido (`index.ts:151-161`), erro genérico ao cliente
(`:209-218`, comentário `API-02`). Nenhum segredo entra no corpo do pedido (`bridgeSchema.ts:10-13`).

**Idempotência e logs.** `idempotency_key` opcional, consultado antes de gastar tokens (`index.ts:136-148`) e gravado em
`ai_runs.idempotency_key` (`:196`), com índice parcial (`20260107000000_remaining_entities.sql:108-109`). **Os prompts não são
registados em BD** — `ai_runs` guarda `operation`, `model`, `prompt_version`, tokens, status; **não** guarda o texto enviado nem
o recebido. `console.error` em falha do provedor (`:210`) não imprime o prompt.

**Fallback.** Se o provedor falha → `ai_runs.status='failed'` + 502 genérico (`:211-218`). Do **lado do cliente**, falha ⇒
`generateFirstDraft` local com `source: "deterministic"` e `fallbackReason` (`generateAi.ts:117-139`), ou os fallbacks do
Architect (`generateArchitect.ts:92-108`). O prompt é, portanto: **fixo na forma, parametrizado nos valores, não
personalizado pelo sistema.**

---

## Divergências entre documentação/copy e implementação

Esta é a secção com maior impacto. Ordenada por gravidade.

1. **`README.md:105` — "Fase 4 · Integrações Oficiais · ✅ Concluída | Handshake OAuth 2.0 do LinkedIn, publicação direta via
   API e gestão de tokens no Vault."**
   *Realidade:* a publicação direta existe (ver §1), mas "Concluída" convive com (a) `docs/issue-tracker.md:93` — "a publicação
   LinkedIn nunca recebe o token — o agendamento falha 'sem token' para sempre; o claim 'LinkedIn publish real' de `e95ae72` é
   falso end-to-end"; (b) ausência de scheduler server-side; (c) `PublishDialog.tsx:45` que marca publicado em modo demo.

2. **`docs/PRD-Motor-Ghost-Profile-v1.2.md:51` — "Fora de âmbito: publicação automática no LinkedIn (a app gera e prepara
   conteúdo; publicar continua manual)."**
   *Realidade:* o código **tem** ciclo automático de publicação a cada 60s (`App.tsx:203-223`) que publica sem interação do
   utilizador no momento do disparo (a "confirmação" é o agendamento prévio). A UI oferece "Agendar Publicação"
   (`CalendarPage.tsx:495`) e "Confirmar & Agendar" (`:999`). O PRD diz que isto é fora de âmbito; o produto fá-lo.
   `docs/threat-model.md:54` também afirma "Não existe publicar automático nesta fase", o que já não corresponde ao código.

3. **`docs/linkedin-matriz-campos-escopos.md:18` — Tabela de caminhos: "C — Publicação … Limitação conhecida: Sem refresh
   automático de token (PUB-01 residual: reconectar quando expirar)".**
   *Realidade:* `linkedin-publish/index.ts:91-115` e `tryRefreshToken` (`:158-238`) implementam refresh automático com
   `grant_type=refresh_token`, reescrita no Vault e marcação `expired`. **O conflito é direto com o próprio comentário do
   ficheiro** (`linkedin-publish/index.ts:12`: "sem refresh automático — ver tracker"). Duas fontes internas contradizem-se:
   sigo o código (prioridade 1) e registo ambas.

4. **`docs/linkedin-matriz-campos-escopos.md:28` — "Locale … ⚠️ não mapeado no `getMe`".**
   *Realidade:* `client.ts:87` mapeia `locale` e `fetchProfileSnapshot` persiste-o
   (`linkedin-oauth-callback/index.ts:238`); `client.ts:88` mapeia também `email_verified`. Documento desatualizado em relação
   ao código.

5. **`apps/desktop/src/ProgressPage.tsx:1080` — "LinkedIn Conectado — Publicação direta ativa via API."**
   *Realidade:* o rótulo depende apenas de `linkedInConnected` (`:1079`). Com uma ligação `connected` mas token expirado e
   refresh falhado, a publicação falha (`linkedin-publish/index.ts:96-105`). E em modo demo com ligação local marcada como
   conectada, a afirmação é factualmente falsa.

6. **`apps/desktop/src/AnalyticsPage.tsx:206` — botão "Exportar Relatório" que só faz
   `toast.info("A exportar relatório executivo em PDF/JSON...")`.**
   *Realidade:* não existe geração de ficheiro. A promessa de exportação não tem implementação.

7. **`apps/desktop/src/AnalyticsPage.tsx:644,655-656` — "Relação Impressão / Visita 5.4%" e "Melhor Janela de Publicação
   Terça & Quinta 08:30–10:00 (GMT+1)".**
   *Realidade:* literais no JSX, apresentados no mesmo bloco de badges que métricas reais (leads), **sem rótulo de fixture** —
   ao contrário do padrão `FIXTURE-01` que o resto do ficheiro respeita (`AnalyticsPage.tsx:42-46,708-712`).

8. **`apps/desktop/src/ConciergePage.tsx:758-759` — "Estou sincronizado com as N histórias registadas no teu Banco de
   Histórias."**
   *Realidade:* o número é real (`stories.length`), mas `ConciergePage.tsx:707-716` e `:995-1001` declaram que o chat **não**
   chama o ai-gateway e que as respostas são fixas. "Sincronizado" é enganador quando o motor de resposta é exemplos estáticos.

9. **`docs/auditoria-2026-09-15-modulo-media.md:33` regista um canário de privacidade**: um ficheiro de teste com IBAN e
   password ficou **decodificável em texto-livre no `localStorage`** via `localPath`/journal, e é essa coluna que
   `packages/sync/src/map.ts:22` sincroniza. `MediaPage.tsx:17-22` afirma que o upload "não lê nem persiste bytes no
   journal/estado" — a afirmação vale para o caminho novo (upload direto ao Storage), mas o audit reporta o caso contrário para
   o caminho de journal. **Conflito documentado, não resolvido sem reprodução em runtime.**

10. **`docs/README.md:88` — "8 entidades com sincronização contínua"** versus **`packages/sync/src/map.ts:6-31`** que mapeia
    **17** entidades. Contagem desatualizada na documentação.

11. **`apps/desktop/src/SettingsPage.tsx:503-533`** — tiles de permissões com check de sucesso dependente de `isConnected`,
    não dos `scopes` efetivamente concedidos/gravados. UI afirma permissões que podem não ter sido concedidas.

12. **`docs/comparacao-sindicate-vs-ghost.md:83`** — comparação atribui ao Ghost "❌ **Não tem**" cron de publicação, mas o
    repositório tem ciclo automático no cliente com publicações reais possíveis. A comparação subestima o produto; em sentido
    inverso, o `README` sobrestima.

---

## Mapa de fontes de dados

| Funcionalidade | UI | Hook/query | Backend | Tabela/RPC | Fonte real ou mock | RLS/multi-tenant |
|---|---|---|---|---|---|---|
| Identidade LinkedIn | `SettingsPage.tsx:426-461` | `store.getLinkedInConnection` (`store.ts:1598`) | PostgREST (JWT utilizador) | `integration_connections.profile_snapshot` | **Real** (OIDC userinfo) | `is_workspace_member` (`20260107000000:148`); escrita por `service_role` |
| Publicação LinkedIn | `PublishDialog.tsx:42` | `publishToLinkedIn` (`publishService.ts:34`) | Edge `linkedin-publish` | `integration_connections` + Vault `linkedin_token_*` | **Real** (API oficial) | `is_workspace_member` no servidor (`linkedin-publish/index.ts:71`) |
| Agendamento | `CalendarPage.tsx:495,999` | `runPublishCycle` (`scheduler.ts:133`) | **Cliente (setInterval)** | `calendar_entries` | **Real mas parcial** (morre com o app) | `is_workspace_member` (`20260107000000:30-44`) |
| Engagements | `DashboardPage.tsx:62-80` | `store.recordEngagement` (`store.ts:1374`) | PostgREST via outbox | `post_engagements` | **Input manual**; impressões sempre 0 | `is_workspace_member` (`20260111000000:28-40`) |
| Analytics | `AnalyticsPage.tsx:91-93` | `store.getAnalytics` (`store.ts:1057`) | **Nenhum** (cálculo local) | deriva de 5 tabelas em memória | **Calculado localmente** + constantes hardcoded | Herda as RLS das tabelas-fonte |
| Tokens/créditos IA | `BillingPage.tsx:92-93` | `store.getCreditBalance` | PostgREST | `credit_transactions`, `workspaces.ai_quota_*` | Real mas parcial | `credit_transactions_select` (`20260906000000:94`); quota via `service_role` |
| Contactos | `ContactsPage.tsx:35` | `store.listContacts`/`upsertContact` | PostgREST via outbox | `contacts` | **Real** (persistido), UI pobre | `is_workspace_member` (`20260107000000:68-82`) |
| Leads | `LeadsPage.tsx:127,166` | `store.listLeads`/`createLead` | PostgREST via outbox | `leads` | **Real** | `is_workspace_member` (`20260902000000:36-50`) |
| Story Bank | `StoriesPage.tsx:114,180` | `store.listStories`/`createStory` | PostgREST via outbox | `story_bank_items` | **Real** | `is_workspace_member` (`20260102000000:47-69`) |
| Geração de conteúdo | `CalendarPage.tsx:327` | `generateDraftWithAI` (`generateAi.ts:44`) | Edge `ai-gateway` → Groq/OpenAI | `ai_runs` (+ `workspaces` quota) | **Real** (parcialmente ligada) | `is_workspace_member` (`ai-gateway/index.ts:118-122`) |
| Geração de conteúdo (fallback) | `StoriesPage.tsx:233`, `OnboardingPage.tsx:191` | `generateFirstDraft` | **Nenhum** (local) | — | **Mock/determinístico** (`generate.ts:296` `source: "template_offline"`) | n/a |
| Chat Concierge | `ConciergePage.tsx:731-1006` | `conciergeEngine` | **Nenhum** | — | **Mock** (canned, declarado em `:707-716`) | n/a |
| Content Gate | `ArchitectPage.tsx`/`DashboardPage.tsx:617-621` | `runGate` | **Nenhum** (local) | `content_gate_results` (local-by-design, `map.ts:13`) | **Calculado localmente** | n/a |
| Media | `MediaPage.tsx:116,140` | `store.listMediaItems`/`createMediaItem` | Storage `media` + PostgREST | `media_items`, `post_media` | **Real** (ficheiros), sem identidade visual | `is_workspace_member` + políticas de bucket (`20260915160000:52-99`) |
| Maturidade/SSI | `ProgressPage.tsx:167-194` | `store.computeMaturity` | **Nenhum** (local) + push | `maturity_snapshots.self_reported_ssi` | Autoreportado (rotulado) | `is_workspace_member` (`20260109000000:32-44`) |
| Notificações de publicação | `App.tsx:212` | `notifyPublishCycle` | Edge `notify` → Brevo/Resend | — | **Real** (documentado como provado em runtime em `docs/wayfinder/map.md:76`) | JWT verificado na função |
| Billing | `BillingPage.tsx`, `AdminPage.tsx` | `store.listBillingRequests` | PostgREST | `billing_requests` | Real | `20260903000000:38-52`, `20260906000000:29` |
| Auditoria de segurança | `AdminPage.tsx` | — | PostgREST | `audit_events` | Real (existe para não desaparecer, `map.ts:24`) | `20260107000000:213-220` |

---

## LinkedIn: matriz de campos, scopes e endpoints

| Campo | Endpoint oficial encontrado | Scope configurado | Persistência | UI | Estado | Limitação |
|---|---|---|---|---|---|---|
| `sub` (identidade) | `GET /v2/userinfo` (`client.ts:10`) | `openid profile` | `profile_snapshot.sub` | indireta (`urn:li:person:<sub>`) | Confirmado no código | — |
| `name` | `GET /v2/userinfo` | `openid profile` | `profile_snapshot.name` | `SettingsPage.tsx:443` | Confirmado no código | — |
| `picture` | `GET /v2/userinfo` | `openid profile` | `profile_snapshot.picture` | `SettingsPage.tsx:426-430` | Confirmado no código | — |
| `email` | `GET /v2/userinfo` | `+ email` | `profile_snapshot.email` | `SettingsPage.tsx:450` | Confirmado no código | — |
| `locale` | `GET /v2/userinfo` | `openid profile` | `profile_snapshot.locale` | Não usado | Confirmado no código | Sem consumidor na UI |
| `email_verified` | `GET /v2/userinfo` | `+ email` | `profile_snapshot.emailVerified` | Não usado | Confirmado no código | Sem consumidor na UI |
| Autor do post | `GET /v2/userinfo` (para URN) | `openid profile` | não persistido | — | Confirmado no código | — |
| Publicação | `POST /rest/posts` (`client.ts:9`) | `w_member_social` | `x-restli-id` devolvido; `calendar_entries.published_at` | `DashboardPage.tsx:734`, `CalendarPage.tsx:782` | Confirmado no código (**não confirmado em runtime**) | Sem `content_items` validation server-side |
| Headline | não usado | não pedido | não | `indisponível` | Não encontrado | Exige Member Data API / Compliance Access (`docs/linkedin-matriz-campos-escopos.md:29`) |
| Sobre / experiências / skills | não usado | não pedido | não | `indisponível` | Não encontrado | idem (`:30`) |
| Ligações (1st-degree) | — | — | não | `indisponível` | Não encontrado | Sem endpoint público (`:31`) |
| Tamanho da rede | — | `r_1st_connections_size` não pedido | não | `indisponível` | Não encontrado | Escopo não pedido no authorize |
| Métricas por post (impressões/likes) | — | `r_organization_social` não pedido | `post_engagements` (manual) | `AnalyticsPage.tsx` | Input manual | Não exposto para perfis pessoais (`:34`) |
| SSI | — | — | `maturity_snapshots.self_reported_ssi` | `ProgressPage.tsx:186-189` | Autoreportado | Nunca exposto por API (`:35`) |
| Refresh de token | `POST /oauth/v2/accessToken` (`linkedin-publish/index.ts:185`) | `refresh_token` | Vault `linkedin_refresh_token_*` | — | Confirmado no código | Sem prova em runtime |

**Scopes exatos e onde estão configurados:**

- Fluxo de conexão/publicação: `["w_member_social","openid","profile","email"]` — `apps/desktop/src/lib/linkedinConnect.ts:52`,
  default em `:87`, default no store `apps/desktop/src/lib/store.ts:1687`, `:1693`.
- Fluxo de login Supabase: `"openid profile email w_member_social"` — `apps/desktop/src/lib/authService.ts:208`.
- Fallback legacy: `"r_liteprofile r_emailaddress w_member_social"` — `authService.ts:221` (escopos obsoletos).

**Redirect URI / callback:**

- `SUPABASE_URL/functions/v1/linkedin-oauth-callback` — `linkedin-oauth-callback/index.ts:26`, `linkedinConnect.ts:39`.
- Pós-callback a UI volta a `${APP_URL}/settings?connected=linkedin` — `linkedin-oauth-callback/index.ts:45-46`.
- Login Supabase: `redirectTo = origin + pathname` — `authService.ts:200-202`. **O client_id/secret do provider OIDC e o
  redirect allow-list vivem no painel Supabase, não neste repositório** — `supabase/config.toml:318-334` só tem a secção
  `[auth.external.apple]` como exemplo, sem bloco `linkedin_oidc`. Bloqueado por segredo/painel.
- `config.toml:158-162`: `site_url = "http://127.0.0.1:3080"` e `additional_redirect_urls = ["http://127.0.0.1:3080",
  "http://localhost:3080"]`.

**`state` e PKCE:** PKCE S256 real no fluxo de conexão (`oauth.ts:25-43`, verifier gerado em `linkedinConnect.ts:47` e
persistido em `linkedinConnect.ts:108`/`:127`); consumo server-side em `linkedin-oauth-callback/index.ts:93`. `state` =
`crypto.randomUUID()` (`linkedinConnect.ts:46`), validado por igualdade sobre linha persistida
(`linkedin-oauth-callback/index.ts:72-81`). **Sem verificação de expiração do `state` e sem ligação ao utilizador autenticado
no callback.** No fluxo Supabase Auth, state/PKCE são geridos pela biblioteca (`handleOAuthCallback`, `authService.ts:245-266`).

---

## Recomendações

Não implementar nada. As três verificações de maior impacto para a próxima sessão de auditoria:

1. ~~**Estado real do ambiente remoto (`grpxjyubijnueirmoinp`)**~~ → **feito em 2026-09-17**: as 23
   tabelas existem e estão expostas, o provider `linkedin_oidc` está ativo, as 4 Edge Functions estão
   deployed. Ver `docs/research/verificacao-remoto-passo-0-2026-09-17.md`. Falta apenas a versão de cada
   função e as suas env vars.
2. **Ciclo OAuth + publicação ponta a ponta com conta de teste,** incluindo o caminho de refresh automático
   (`linkedin-publish/index.ts:94-106`) e a confirmação de que `x-restli-id` chega e é persistido em `calendar_entries`.
3. **Reproduzir em runtime os comportamentos que a copy esconde:** (a) `PublishDialog` em modo demo marcando um post como
   publicado — **corrigido no commit `d525e75`, com teste de regressão**; (b) comportamento do ciclo de agendamento com o
   app fechado, para confirmar que nenhuma publicação ocorre (prova da ausência de scheduler server-side) — **pendente**.
4. ~~**Explicar a divergência repo↔remoto**~~ → **verificado e inexistente**: `story_suggestions.idempotency_key`
   está declarada na migration do repo (`20260102000000_story_bank_items.sql:34`). O esquema remoto
   corresponde exatamente às migrations. Nada a investigar.

---

## Metodologia (breve)

Varredura de `apps/desktop/src` (78 ficheiros TS/TSX, incluindo todas as páginas, `lib/` e `stores/`), `packages/`
(`linkedin`, `ai-gateway`, `content-engine`, `analytics`, `domain`, `sync`), `supabase/` (32 migrations, `seed.sql`,
`config.toml`, 4 Edge Functions, `tests/`), `scripts/`, `.github/workflows/ci.yml` e `vercel.json`; leitura de contexto em
`docs/` (PRD, matriz LinkedIn, threat-model, auditorias anteriores, ADR-0001, wayfinder). Termos de busca principais:
`scope`, `openid`, `w_member_social`, `profile_snapshot`, `snapshot_synced_at`, `feedback`, `embedding`, `preference`,
`connection_phase`, `tier`, `priority`, `storyBankItemId`, `contentItemId`, `viralScore`, `hookScore`, `persist(`,
`localStorage`, `cron`, `schedule`, `mock`, `placeholder`. **Não houve acesso à base de dados nem a qualquer serviço externo**
(leitura estática + `git rev-parse`/`git status` apenas).

---

## Limitações

- **Não confirmado em runtime** (verificação necessária indicada em cada §): um ciclo OAuth e uma publicação reais; um
  `INSERT` real em `ai_runs` para as operações adicionadas em `20260912000000`; o comportamento dos tiles de scopes face aos
  scopes concedidos. **(O estado do remoto foi verificado depois desta auditoria — ver `docs/research/verificacao-remoto-passo-0-2026-09-17.md`:**
  **23 tabelas presentes, `linkedin_oidc` ativo, 4 funções deployed.)**
- **Bloqueado por segredo/painel:** client_id/secret do LinkedIn e configuração do provider `linkedin_oidc` no painel Supabase
  não estão neste repositório; não é possível confirmar quais produtos LinkedIn estão aprovados para a app (linhas ⚠️ de
  `docs/linkedin-matriz-campos-escopos.md`). *(O facto de o provider estar ativo foi confirmado depois, via
  `auth/v1/settings`.)*
- **Não confirmei** o estado do remote de Postgres por leitura direta (não houve consulta; regra read-only respeitada).
  *(Verificado depois, por sonda read-only via PostgREST.)*
- **Não confirmei** a existência/ausência de TipTap no editor de rascunho com busca conclusiva (o `PLR` lista TipTap na stack
  e o editor observado é um `textarea`; assinalado como divergência, não como facto).
- **A ausência de TipTap ficou comprovada por duas vias independentes** (dependências em `apps/desktop/package.json` e `grep`
  por `tiptap|ProseMirror|useEditor` em `apps/desktop/**`), mas **não** confirmei se existirá noutro workspace do monorepo.
- **Não confirmado em runtime:** que o TanStack Router/Query listado na stack (`apps/desktop/package.json:32-33`) esteja
  efetivamente a ser usado pelo encaminhamento (a navegação observada é feita por estado de página em `appState.ts:124`). Não
  investiguei este ponto em profundidade por estar fora das 10 perguntas.
- **Contradições que ficam por resolver** (registadas, não arbitradas): `docs/PRD-Motor-Ghost-Profile-v1.2.md:51` e
  `docs/threat-model.md:54` vs `App.tsx:203-223` (publicação automática); `MediaPage.tsx:17-22`
  vs `docs/auditoria-2026-09-15-modulo-media.md:33` (bytes no journal). **Resolvidas depois:** o refresh automático
  (`docs/linkedin-matriz-campos-escopos.md` foi corrigido no commit `0fb68a6`) e a contagem
  22 tabelas vs 32 migrations (reconciliada: 9 migrations não criam tabelas).
- **Os seis subagentes de investigação paralela lançados nesta sessão falharam antes de produzir output**; a investigação foi
  conduzida diretamente pelo agente principal, pelo que a cobertura de cada pergunta é a que está citada acima e não uma
  varredura exaustiva independente.
- **Correção de um erro desta auditoria:** a conclusão "o remoto pode não ter as tabelas" era **falsa**. Uma sonda inicial de
  2026-09-17 pareceu confirmá-la, mas falhou por bug de interpolação no próprio comando; a sonda corrigida provou o contrário
  (23 tabelas presentes, `linkedin_oidc` ativo, 4 funções deployed). Detalhe em
  `docs/research/verificacao-remoto-passo-0-2026-09-17.md` (secção "RETRATAÇÃO").

---

## Não fiz

"Nenhuma alteração de código, migrations, configurações, dados ou secrets foi realizada."

O único ficheiro criado é este relatório: `docs/research/ghost-profile-current-state-integrations-content-2026-09-16.md`.
Não houve execução de migrations, seeds, testes, builds, nem qualquer chamada a LinkedIn, Groq, OpenAI, Supabase, Resend ou
Brevo. Nenhum token, client secret, refresh token, dado pessoal real ou conteúdo do Vault foi lido ou reproduzido.