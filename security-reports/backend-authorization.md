# Backend Authorization — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura de código das Edge Functions, sync gateway, migrations e
domínio. **Sem chamadas live** contra o projeto Supabase (autorização da
auditoria não cobre o uso de credenciais; só análise estática).

## 1. Superfície do backend

Não há servidor HTTP próprio. A superfície server-side é:

1. **Edge Function `ai-gateway`** — POST `{url}/functions/v1/ai-gateway`.
2. **Edge Function `linkedin-oauth-callback`** — GET `{url}/functions/v1/linkedin-oauth-callback`.
3. **Supabase REST/PostgREST** — consumido por `packages/sync/src/gateway.ts`
   (upsert/delete) e por `supabase-js` no desktop.
4. **Postgres + RLS** — fronteira de autorização de dados (ver database-rls-audit.md).

## 2. Análise por endpoint

### BA-01 · ai-gateway (Edge Function)

- **Método/Caminho:** POST `/functions/v1/ai-gateway`.
- **Autenticação:** Bearer JWT obrigatório — `supabase.auth.getUser(token)` → 401 se inválido/ausente.
- **Autorização:** `is_workspace_member(body.workspaceId)` via RPC → 403 se não for membro.
- **Quota:** verificada ANTES do primeiro token (429 se esgotada).
- **Idempotência:** `idempotency_key` verificada em `ai_runs` (409 se repetida).
- **Recurso protegido:** execução de IA (tokens/custo) + `ai_runs` + quota da workspace.
- **Validação de propriedade:** RPC `is_workspace_member` (security definer, search_path=public).
- **Operações permitidas:** geração de texto; regista AiRun; atualiza `ai_quota_used_tokens`.
- **Erros:** 400 (payload), 401 (auth), 403 (não-membro), 409 (idempotência), 429 (quota), 500 (sem key), 502 (provedor).
- **CORS:** `Access-Control-Allow-Origin: *` — **nota:** com JWT obrigatório, o
  CORS permissivo não expõe dados; mas impede o uso de credenciais
  `credentials: include`. Aceitável.
- **IDOR/BOLA:** o cliente envia `workspaceId`; o backend valida membership via
  `is_workspace_member`. **Nenhum caminho para aceder a workspace de outro
  utilizador.**
- **Rate limit:** não há rate-limit próprio da função (o Supabase Gateway tem
  rate limits por IP a nível de plataforma). Achado informativo.
- **Logs de auditoria:** `ai_runs` regista cada execução (workspace, model,
  tokens, idempotency, timestamps). OK.
- **Veredito:** **OK — bem desenhado.**

#### Sub-achado BA-01a · BAIXO — fallback service_role→anon
`const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? SUPABASE_ANON_KEY;`
Se o service_role não estiver configurado, o `adminClient` usa a anon key —
degrada privilégios em vez de falhar. **Correção:** remover o fallback e falhar
com erro de configuração (duplicado de S-11 em secrets-audit.md).

#### Sub-achado BA-01b · BAIXO — mensagens de erro do provedor podem vazar detalhes
`{ error: "provedor falhou: <message>" }` inclui a mensagem do fetch (ex. URL,
status) que pode conter detalhes internos. **Correção:** logar server-side e
devolver erro genérico ao cliente.

### BA-02 · linkedin-oauth-callback (Edge Function)

- **Método/Caminho:** GET `/functions/v1/linkedin-oauth-callback?code=&state=`.
- **Autenticação:** não tem sessão (é callback de OAuth do LinkedIn) — autenticado pelo `state` persistido.
- **CSRF:** `state` validado contra `integration_connections.oauth_state` (single-use — `token_ref` já preenchido → 403).
- **PKCE:** `code_verifier` persistido e usado na troca server-side.
- **Segredo:** `LINKEDIN_CLIENT_SECRET` do env/Vault, nunca do cliente.
- **Armazenamento do token:** `vault_create_secret` → token no Vault; `integration_connections.token_ref = secretId` (referência, não o token).
- **Validação de propriedade:** o state foi criado pelo cliente autenticado (via
  UI), então o workspace dono do state é quem é ligado. **Risco:** se um
  atacante obtiver um `state` válido, poderia completar o OAuth nesse workspace
  — mas o state é um UUID aleatório gerado no cliente e persistido; a obtenção
  exigiria acesso ao workspace. Aceitável.
- **Erros:** 400 (falta code/state), 403 (state inválido/usado), 500 (sem credenciais), 502 (troca falhou).
- **CORS:** `*` — aceitável (sem dados sensíveis na resposta).
- **Veredito:** **OK.**

### BA-03 · Sync SupabaseGateway (PostgREST)

- **Arquivos:** `packages/sync/src/gateway.ts`, `map.ts`, `sync.ts`, `engine.ts`/`outbox`.
- **Autenticação:** `createClient(url, anonKey, { global: { headers: { Authorization: Bearer <accessToken> } } })`.
  Sem `accessToken`, usa anon (não há RLS para anon → falha).
- **Autorização:** RLS por workspace via `is_workspace_member`.
- **Tabelas:** `tableFor(entity)` usa `ENTITY_TABLES` fixo — **não permite
  apontar para tabelas arbitrárias** (evita mass assignment a tabelas internas).
- **Payload:** `toDbRow` mapeia camelCase→snake_case e omite null/undefined.
  O payload vem do outbox local; campos `workspace_id` são os do domínio.
- **IDOR:** upsert de linha de outra workspace seria bloqueado por RLS
  (`is_workspace_member(workspace_id)` no with check).
- **Mass assignment:** um utilizador só pode escrever nas colunas do payload —
  e o RLS `with check` bloqueia workspace alheia. Na própria workspace, pode
  alterar o próprio conteúdo (esperado).
- **Potencial fraqueza — status publicado:** o outbox pode conter um
  `content_item` com `status: "published"` enviado pela UI. O **trigger
  `content_gate_guard`** (server-side, security definer) bloqueia a transição
  para published sem gate aprovado — independente do que o cliente enviar.
  **Veredito: RLS + trigger protegem.**
- **Logs de auditoria:** `audit_events` existe; insert policy permite membros
  (ver database-rls-audit.md BA/DB-XX — risco de falsificação).
- **Veredito:** **OK**, com nota sobre `audit_events`.

### BA-04 · Rust/Tauri

- **Arquivo:** `apps/desktop/src-tauri/src/lib.rs`.
- **Superfície:** apenas `greet(name)` — sem comandos de dados, sem auth
  server-side local. Capabilities mínimas (`core:default`, `log:default`).
- **Veredito:** OK (superfície mínima).

## 3. Matriz de risco IDOR/BOLA

| Caminho | Auth? | Membership? | Propriedade? | Risco IDOR |
|---|---|---|---|---|
| ai-gateway | JWT | RPC is_workspace_member | workspace_id | Bloqueado |
| linkedin-oauth-callback | state | state single-use | state→workspace | Baixo (state UUID) |
| Supabase REST (sync) | JWT | RLS is_workspace_member | workspace_id | Bloqueado |

## 4. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| BA-01 | OK | ai-gateway auth+quota+idempotência | PASS |
| BA-01a | Baixa | fallback service_role→anon | A corrigir |
| BA-01b | Baixa | mensagens de erro do provedor vazam detalhe | A corrigir |
| BA-02 | OK | OAuth callback state+PKCE+Vault | PASS |
| BA-03 | OK | Sync com RLS + trigger gate | PASS |
| BA-04 | OK | Tauri superfície mínima | PASS |

**Conclusão:** a autorização server-side é sólida — JWT + membership + RLS +
trigger de gate. Sem achados críticos ou altos. Correções menores: remover
fallback service_role→anon, genericizar erros do provedor, rever permissões de
insert em `audit_events` (ver database-rls-audit.md).