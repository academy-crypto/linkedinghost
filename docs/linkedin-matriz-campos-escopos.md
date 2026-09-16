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
> e a sonda de 2026-09-17 provou que é pior — **o schema `public` está vazio**,
> ver `docs/research/verificacao-remoto-passo-0-2026-09-17.md`.

**Regra de exibição (invariante PLR/PRD):** campo sem fonte oficial autorizada
aparece na UI como **`indisponível`** — nunca como número ou texto inventado.

## 1. Caminhos de integração hoje existentes (código real)

| Caminho | Onde | O que rende | Limitação conhecida |
|---|---|---|---|
| A — Login via Supabase (`linkedin_oidc`) | `authService.signInWithLinkedIn` | Identidade do utilizador Supabase (`user_metadata`: nome, foto, e-mail, `sub`) | Não dá token para publicar; nada persistido em `integration_connections`. **Provider confirmado ativo no projeto remoto** (`auth/v1/settings` → `linkedin_oidc: true`, sonda de 2026-09-17) |
| B — Ligação via OAuth próprio + Edge Function | `linkedinConnect.ts` → `linkedin-oauth-callback` | Token no Vault (publicação) + snapshot `/v2/userinfo` (LINK-01) | Função **deployed** no remoto (sonda 2026-09-17); a escrita do snapshot depende das tabelas, que **não existem no remoto** — ver §5 |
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

## 5. Estado do ambiente remoto (sonda de 2026-09-17)

Medição read-only contra o projeto `grpxjyubijnueirmoinp`. Detalhe completo e
método: `docs/research/verificacao-remoto-passo-0-2026-09-17.md`.

| Sonda | Resultado |
|---|---|
| `GET /auth/v1/health` | 200 · GoTrue v2.197.0 |
| `GET /auth/v1/settings` | 200 · `linkedin_oidc: true`, `email: true` |
| `GET /rest/v1/<tabela>` (28 tabelas, incl. `workspaces`, `integration_connections`) | **404 `PGRST205` em todas** |
| Controlo negativo (nome inventado) | 404 `PGRST205` — **igual**, o que prova que o remoto responde às tabelas reais como a um nome inexistente |
| Edge Functions `ai-gateway`, `linkedin-publish`, `notify` | 401 `token inválido` → deployed, a validar auth |
| Edge Function `linkedin-oauth-callback` | 400 `faltam code/state` → deployed |
| Edge Function `publish-scheduled` | 404 → não existe (Fase 1) |

**Leitura:** o Auth e as Edge Functions estão vivos, mas o schema `public` **não
tem tabelas**. O `profile_snapshot` de LINK-01 não pode ser gravado até as
migrations serem aplicadas. A afirmação anterior de `docs/issue-tracker.md:400`
("22/22 tabelas OK via anon/PostgREST") **não se confirma** hoje; como a sonda
usa o mesmo método e inclui controlo negativo, a medição de 2026-09-17 é a que
vale.
