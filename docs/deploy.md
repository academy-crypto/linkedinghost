# Deploy e configuração de ambiente

> Criado na auditoria de 2026-09-10. Antes deste ficheiro não existir nenhuma
> documentação do build web (Vercel), das variáveis de ambiente reais nem do deploy
> das 4 Edge Functions — as instruções de `docs/supabase-setup.md` estavam paradas
> na Fase 2 (7 migrações, 2 funções).

## 1. Superfícies de execução

| Superfície | Como se constrói | Estado |
|---|---|---|
| SPA web (Vercel) | `vercel.json`: `installCommand: pnpm install`, `buildCommand: pnpm run build`, `outputDirectory: apps/desktop/dist` | activo — preview e produção via integração GitHub (PR #1 fundido) |
| Desktop (Tauri) | `apps/desktop/src-tauri/` + job `tauri` na CI (`.github/workflows/ci.yml:134`) | constrói na CI, mas **o renderer não usa `@tauri-apps/api`** (0 referências em `apps/desktop/src`) — nenhuma função depende de IPC Rust hoje |
| Backend | `supabase/migrations/` (24 ficheiros), `supabase/functions/` (4), `supabase/tests/database/` (pgTAP) | migrações aplicadas em produção (SCHEMA-01); **funções sem deploy confirmado** |

O rewrite `/{*} → /index.html` (`vercel.json`) é necessário porque a app **não tem
router**: o callback OAuth chega por *query/hash* (`apps/desktop/src/lib/authService.ts:227`)
e a navegação é feita por estado (`lib/appState.ts:95` `setPage`).

## 2. Variáveis de ambiente

### 2.1 Cliente (Vite — entram no bundle, só valores públicos)

| Variável | Leitura | Obrigatória | Nota |
|---|---|---|---|
| `VITE_SUPABASE_URL` | `lib/authService.ts:26`, `lib/syncService.ts:27` | sim (modo cloud) | o `authService` valida `^https://` e lança erro nomeando a variável (`:35-39`) |
| `VITE_SUPABASE_ANON_KEY` | `lib/authService.ts:27`, `lib/syncService.ts:28` | sim (modo cloud) | pública por design; **não** é segredo |
| `VITE_DEMO_MODE` | `lib/authService.ts:63` | não | tem de ser literalmente `"true"` para o modo demo (AA-02) |
| `VITE_LINKEDIN_CLIENT_ID` | `lib/linkedinConnect.ts:30` | só para ligar LinkedIn | ⚠ **não está no `.env.example`** (que lista `LINKEDIN_CLIENT_ID`, a variante *server-side*) |

> ⚠ `lib/syncService.ts:26-30` tem uma **cópia própria** de `supabaseConfig()` **sem** a
> validação/`trim()` adicionada ao `authService.ts` no ciclo DEPLOY-01. Uma URL inválida
> passa silenciosamente no caminho de sync. Registado como `DEPLOY-02`.

### 2.2 `.env.example` vs código — divergências conhecidas

`VITE_SUPABASE_PUBLISHABLE_KEY` está no `.env.example:14` mas **não é lido** por ninguém;
`VITE_LINKEDIN_CLIENT_ID` é lido e **falta** no exemplo. As chaves `AI_*`, `LINKEDIN_*`
do `.env.example` são **secrets de Edge Function** (secção 2.3), não env do cliente —
manter uma lista única no painel Supabase evita que alguém as cole num `.env` local.

### 2.3 Edge Functions (secrets do projeto Supabase — nunca no repo)

| Função | Segredos necessários (via `Deno.env`) |
|---|---|
| `ai-gateway` | `SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER_API_KEY`, `AI_BASE_URL`, `AI_MODEL` (`index.ts:24-29`; fallback Vault `AI_PROVIDER_API_KEY`/`AI_MODEL`) |
| `linkedin-oauth-callback` | `SUPABASE_SERVICE_ROLE_KEY` (obrigatório — `index.ts:18` com `!`), `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` (ou Vault) |
| `linkedin-publish` | `SUPABASE_SERVICE_ROLE_KEY` (`index.ts:22`) — sem ele falha fechado |
| `notify` | `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM` (`index.ts:19-23`) |

`SUPABASE_URL` e `SUPABASE_ANON_KEY` são injetados pelo runtime do Supabase.

## 3. Sequência de deploy do backend

```bash
# 1. Migrações — os 24 ficheiros de supabase/migrations/ por ordem lexicográfica
#    (a ordem importa: 20260906500000_contacts_priority.sql tem de correr antes de
#     20260907000000_contacts_priority_align_domain.sql, que depende do seu CHECK.
#     Ver SCHEMA-01 pelo motivo da renomeação.)
supabase db push --linked

# 2. Testes de base de dados (pgTAP, 30 asserções em rls.test.sql + helpers)
#    EXIGE Docker. Sem ele, corre só na CI (job db-tests).
supabase test db

# 3. Edge Functions — as quatro usam --no-verify-jwt porque validam o JWT dentro
#    da função (auth.getUser). Ver advertência na secção 4.
supabase functions deploy ai-gateway            --no-verify-jwt
supabase functions deploy notify                --no-verify-jwt
supabase functions deploy linkedin-publish      --no-verify-jwt
supabase functions deploy linkedin-oauth-callback --no-verify-jwt

# 4. Secrets
supabase secrets set AI_PROVIDER_API_KEY=… AI_MODEL=… LINKEDIN_CLIENT_ID=… \
  LINKEDIN_CLIENT_SECRET=… RESEND_API_KEY=… RESEND_FROM=…
```

## 4. Assimetria dev/prod que ainda não está fechada

`supabase/config.toml` **não tem nenhuma secção `[functions.*]`**. Em `supabase start`
local as funções correm então com a verificação de JWT por omissão do gateway, enquanto
em produção são deployadas com `--no-verify-jwt`. Consequência prática: o
`linkedin-oauth-callback` (destino de redirect do LinkedIn, `GET` sem header
`Authorization`) responde 401 em local e funciona em produção — ou seja, **o fluxo OAuth
não é testável em `supabase start` sem configurar `verify_jwt = false` por função**.
Registado como `DEPLOY-03`.

## 5. Configuração de Auth para os domínios web (com porta a bater certo)

Portas reais do projeto: **1420** para o dev server (`apps/desktop/vite.config.ts:16`,
`strictPort`) e **4173** para o servidor do Playwright (`apps/desktop/playwright.config.ts:25-26`).

`supabase/config.toml:158` define `site_url = "http://127.0.0.1:3080"` e `:162`
`additional_redirect_urls = ["http://127.0.0.1:3080", "http://localhost:3080"]` — **nenhuma
dessas portas corresponde à app** (3080 é a porta de um painel de tooling, não do Vite).
Resultado: em local, qualquer fluxo de redirect de Auth cai num URL que a app não serve.
Registado como `DEPLOY-04`.

Para o preview e a produção Vercel é preciso adicionar os domínios respetivos às
*redirect URLs* do painel Supabase (Auth → URL Configuration); sem isso o login de
email/password e o OAuth falham só no ambiente cloud, não em local. O `project_id` real
(`grpxjyubijnueirmoinp`) já está versionado em `supabase/config.toml:5` — é um
identificador público, não um segredo, mas não deve ser usado como valor de `site_url`.

## 6. Checklist pós-deploy (o que fica provado, não assumido)

1. `login` com utilizador criado no dashboard (Auto Confirm) — não com `signUp` (o
   rate-limiter do Supabase bloqueia-o; ver DEPLOY-01 no tracker).
2. Onboarding completo num **segundo dispositivo** — prova o `SYNC-01`/`SYNC-03`
   (o push do workspace e a ausência de pull). ⚠ Este passo **não é substituído** pelo
   `pnpm run test:e2e`: o E2E força `VITE_DEMO_MODE=true` (`playwright.config.ts:30-36`) e o
   botão "Sincronizar" do spec é respondido pelo `DemoGateway` (`syncService.ts:9-17`), que
   marca tudo como enviado sem enviar nada (`E2E-02`). Só há prova de sync quando houver
   duas sessões reais na mesma conta.
3. `generate_headline` / `generate_about` / `generate_hashtags` pelo módulo Architect —
   devem **funcionar** (o `CHECK` de `ai_runs.operation` foi alinhado com as 14 operações em
   `20260906000000:99-109`; a alegação em contrário foi refutada na auditoria). O que há a
   observar é `AI-03`: o `prompt_version` gravado em `ai_runs` é sempre o base, nunca o da
   operação (`ai-gateway/index.ts:232`).
4. Ligar LinkedIn pelo OAuth e confirmar que `integration_connections` fica com
   `status='connected'` e `expires_at` preenchido (`LINK-01`).
5. `pnpm test` e `pnpm typecheck` verdes localmente antes do push (baseline atual:
   423/423, 0 erros de lint, 9 warnings pré-existentes).

## 7. Ficheiros relacionados

`docs/supabase-setup.md` (instruções MCP), `docs/governance.md` (política de segredos),
`docs/issue-tracker.md` (ciclos DEPLOY-01, SCHEMA-01, RLS-01, CI-01, PUB-01),
`docs/auditoria-2026-09-10-recomendacoes.md` (prioridades).
