# Matriz de campos × escopos × endpoints — LinkedIn (LINK-01)

**Data:** 2026-09-14 · **Revisto em:** 2026-09-17 (contra `bee7340` / código em
`linkedin-publish`) · **Estado das fontes:** construída a partir do conhecimento
estabelecido da plataforma LinkedIn; linhas marcadas ⚠️ exigem **verificação
humana no portal de developers.linkedin.com** antes de qualquer promessa ao
utilizador (regra do projeto: nenhum facto de API de terceiros é aceite sem
fonte). Nenhum dado nesta matriz foi inventado para preencher UI.

> **Correção de 2026-09-17 (Fase 0.6 do plano de correção).** Três afirmações
> desta matriz contradiziam o código e foram corrigidas: (1) o refresh de token
> **existe** e é automático (§1, caminho C); (2) `locale` **está** mapeado e
> persistido (§2); (3) o estado do remoto era dado como "pendente de ação humana"
> — a sonda de 2026-09-17 confirmou que **está aplicado** (§5), embora uma primeira
> versão dessa sonda tenha concluído o contrário por erro de método do próprio
> comando. A retratação está em
> `docs/research/verificacao-remoto-passo-0-2026-09-17.md`.

**Regra de exibição (invariante PLR/PRD):** campo sem fonte oficial autorizada
aparece na UI como **`indisponível`** — nunca como número ou texto inventado.

## 1. Caminhos de integração hoje existentes (código real)

| Caminho | Onde | O que rende | Limitação conhecida |
|---|---|---|---|
| A — Login via Supabase (`linkedin_oidc`) | `authService.signInWithLinkedIn` | Identidade do utilizador Supabase (`user_metadata`: nome, foto, e-mail, `sub`) | Não dá token para publicar; nada persistido em `integration_connections`. **Provider confirmado ativo no projeto remoto** (`auth/v1/settings` → `linkedin_oidc: true`, sonda de 2026-09-17) |
| B — Ligação via OAuth próprio + Edge Function | `linkedinConnect.ts` → `linkedin-oauth-callback` | Token no Vault (publicação) + snapshot `/v2/userinfo` (LINK-01) | Função **deployed** e tabelas **presentes** no remoto (sonda corrigida de 2026-09-17 — ver §5). A escrita do snapshot tem onde ser gravada; o que falta é a prova de ponta a ponta com conta real |
| C — Publicação | `linkedin-publish` (usa token do Vault + `getMe` para o `author` urn) | Publicação com aprovação humana (RF-05) | **Refresh automático implementado** (`linkedin-publish/index.ts:91-115` e `tryRefreshToken` em `:158-238`, com `grant_type=refresh_token`, reescrita no Vault e marcação `expired`). Residual: o refresh só corre quando o token está a menos de 5 minutos de expirar (`:92`), e uma falha de refresh obriga o utilizador a reconectar |

## 2. Matriz de campos

| Campo | Fonte oficial | Escopo necessário | Endpoint | Persistido? | Exibido? | Estado atual | Ação |
|---|---|---|---|---|---|---|---|
| Identificador do membro (`sub`) | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ desde LINK-01 (`integration_connections.profile_snapshot`) | só proveniência | OK | — |
| Nome completo | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings (identidade + proveniência) | OK | propagar a Dashboard/Progress |
| Foto de perfil | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings | OK | — |
| E-mail | Sim (OIDC) | `+ email` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings | OK | — |
| Locale | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ mapeado em `getMe` (`packages/linkedin/src/client.ts:87`) e persistido no snapshot (`linkedin-oauth-callback/index.ts:238`) | ❌ sem consumidor na UI | mapeado, não exibido | opcional: mostrar ou remover do snapshot |
| **Headline** | ⚠️ **não** vem no OIDC userinfo; exige Member Data API com **Compliance Access** (aprogação extra da LinkedIn) ⚠️ | (fora dos escopos atuais) | `GET /rest/v2/memberProfile` (?) | ❌ | ❌ — UI mostra `indisponível` | **indisponível por permissão**, não por bug | Verificar produto/`Compliance Access` no portal; só depois adicionar escopo e mapeamento |
| Experiência/formação/skills | ⚠️ Member Data API (Compliance Access) | idem | idem | ❌ | ❌ | indisponível | idem |
| **Ligações (1st-degree contacts)** | **Não existe endpoint público** para listar ligações de terceiros (API oficial nunca expôs a rede; `r_networkprofile` foi descontinuado) ⚠️ | — | — | ❌ | ❌ | **indisponível estruturalmente** | Nunca prometer "todas as conexões"; CRM continua alimentado pelo utilizador |
| Tamanho da rede (nº de ligações) | Sim (limitado) | `r_1st_connections_size` ⚠️ | `GET /rest/v2/networkSizes` (?) | ❌ | ❌ | não pedido no authorize | Decidir produto; verificar endpoint/escopo |
| Posts criados **por esta app** | Sim | `w_member_social` | `GET /rest/posts` (?) ⚠️ | parcial (content_items locais + `post_id` do `x-restli-id` em `calendar_entries`) | ✅ lista editorial | publicações app↔Postgres↔LinkedIn provadas (PUB-01) | listar por autor se o endpoint o permitir a contas pessoais ⚠️ |
| Impressões/likes/comentários dos posts | ⚠️ Analytics por post para contas **pessoais** não é exposto (só `r_organization_social` para páginas de organização); no perfil pessoal o LinkedIn só mostra métricas na própria UI | `r_organization_social` (só organizações) | `GET /rest/organizationalEntityShareStatistics` (?) | ❌ | ❌ (inputs manuais marcados `manual` via `SourceBadge`) | **indisponível estruturalmente para perfis pessoais** | Não desenvolver scraping; manter registo manual honesto |
| SSI | **Nunca** exposto por API alguma | — | — | ❌ | ✅ como "SSI autorreportado" (ProgressPage) | estimado/autorreportado — rotulado como tal | manter rótulo; nunca chamar "oficial" |
| Contas de organização do membro | Sim | `r_organization_admin` ⚠️ | `GET /v2/organizationalEntityAcls` (?) | ❌ | ❌ | fora do scope atual | futuro ticket de produto |

**Legenda ⚠️** = exige confirmação humana no portal LinkedIn (produtos disponíveis ao app atual, nomes exatos de endpoints REST e versões `LinkedIn-Version`) antes de ser implementado ou prometido.

## 3. O que LINK-01 alterou (2026-09-14)

1. `linkedin-oauth-callback` passa a chamar `GET /v2/userinfo` **server-side**
   após a troca de token e grava `{sub, name, picture, email, locale?,
   emailVerified?, source, fetchedAt}` em
   `integration_connections.profile_snapshot` (nunca tokens). Confirmado em
   `linkedin-oauth-callback/index.ts:233-242`.
2. Migration `20260914000000_linkedin_profile_snapshot.sql` adiciona
   `profile_snapshot jsonb` + `snapshot_synced_at timestamptz` (sem mudança de
   políticas RLS; escrita só por service_role).
3. UI (Settings) mostra o snapshot com proveniência e data; sem snapshot diz
   `indisponível` com o motivo.
4. O texto que prometia "sincronização de audiência e engajamento orgânico"
   foi substituído pela verdade do produto.

## 4. Pendências que este documento deixa explícitas

- Deploy da Edge Function e aplicação da migração (humanas).
- Reconexação OAuth real para provar o snapshot de ponta a ponta (humano,
  conta de dev confirmada).
- Verificação portal a portal das linhas ⚠️.

## 5. Estado do ambiente remoto (sonda de 2026-09-17, corrigida)

Medição read-only contra o projeto `grpxjyubijnueirmoinp`. Detalhe completo, método e a retratação de
uma primeira medição errada: `docs/research/verificacao-remoto-passo-0-2026-09-17.md`.

> **Nota de retratação.** Uma primeira versão desta secção afirmava que o schema `public` não tinha
> tabelas, com base num `PGRST205` em todas as sondas. Era um **erro de método**: o comando em
> PowerShell interpolava mal o nome da tabela (`"$t?select=..."` é lido como a variável `$t?select`),
> pelo que os pedidos iam **sem tabela nenhuma**. A sonda corrigida confirma o oposto.

| Sonda | Resultado |
|---|---|
| `GET /auth/v1/health` | 200 · GoTrue v2.197.0 |
| `GET /auth/v1/settings` | 200 · `linkedin_oidc: true`, `email: true` → **provider OIDC do LinkedIn ativo** |
| `GET /rest/v1/<tabela>` (23 tabelas do schema, incl. `workspaces`, `integration_connections`) | **200 em 22**; `workspace_members` em **400 `42703`** porque não tem coluna `id` (chave primária composta) — o que **confirma** a tabela |
| Controlo negativo (nome inventado) | 404 `PGRST205` com `hint: "Perhaps you meant the table 'public.contacts'"` → catálogo carregado |
| Edge Functions `ai-gateway`, `linkedin-publish`, `notify` | 401 `token inválido` → deployed, a validar auth |
| Edge Function `linkedin-oauth-callback` | 400 `faltam code/state` → deployed |
| Edge Function `publish-scheduled` | 404 → não existe (Fase 1) |

**Leitura:** o schema está íntegro, as RLS estão ativas (0 linhas devolvidas ao cliente anónimo é o
comportamento correto) e o `profile_snapshot` de LINK-01 tem onde ser gravado. O que continua **não
confirmado em runtime** é o ciclo OAuth de ponta a ponta e o consumo real de tokens — exigem sessão
autenticada.

**Comparação repo↔remoto:** o esquema remoto corresponde **exatamente** ao que as 32 migrations do repo
produzem (23 tabelas, mesmas colunas e tipos). Não há divergência.

**Nota para a Fase 1:** a única verificação de role server-side que existe no sistema é
`public.is_workspace_approver` (`20260906000000_billing_rbac_and_credits_ledger.sql:11`), usada só na
policy de `billing_requests`. A publicação não usa nada equivalente, apesar de
`workspace_members.role` incluir `approver`.
