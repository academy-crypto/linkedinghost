# Matriz de campos × escopos × endpoints — LinkedIn (LINK-01)

**Data:** 2026-09-14 · **Estado das fontes:** construída a partir do conhecimento
estabelecido da plataforma LinkedIn; linhas marcadas ⚠️ exigem **verificação
humana no portal de developers.linkedin.com** antes de qualquer promessa ao
utilizador (regra do projeto: nenhum facto de API de terceiros é aceite sem
fonte). Nenhum dado nesta matriz foi inventado para preencher UI.

**Regra de exibição (invariante PLR/PRD):** campo sem fonte oficial autorizada
aparece na UI como **`indisponível`** — nunca como número ou texto inventado.

## 1. Caminhos de integração hoje existentes (código real)

| Caminho | Onde | O que rende | Limitação conhecida |
|---|---|---|---|
| A — Login via Supabase (`linkedin_oidc`) | `authService.signInWithLinkedIn` | Identidade do utilizador Supabase (`user_metadata`: nome, foto, e-mail, `sub`) | Não dá token para publicar; nada persistido em `integration_connections` |
| B — Ligação via OAuth próprio + Edge Function | `linkedinConnect.ts` → `linkedin-oauth-callback` | Token no Vault (publicação) + **snapshot `/v2/userinfo` desde LINK-01** | A migração `20260914000000` e o redeploy da função são **pendentes de ação humana** |
| C — Publicação | `linkedin-publish` (usa token do Vault + `getMe` para o `author` urn) | Publicação com aprovação humana (RF-05) | Sem refresh automático de token (PUB-01 residual: reconectar quando expirar) |

## 2. Matriz de campos

| Campo | Fonte oficial | Escopo necessário | Endpoint | Persistido? | Exibido? | Estado atual | Ação |
|---|---|---|---|---|---|---|---|
| Identificador do membro (`sub`) | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ desde LINK-01 (`integration_connections.profile_snapshot`) | só proveniência | OK | — |
| Nome completo | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings (identidade + proveniência) | OK | propagar a Dashboard/Progress |
| Foto de perfil | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings | OK | — |
| E-mail | Sim (OIDC) | `+ email` | `GET /v2/userinfo` | ✅ LINK-01 | ✅ Settings | OK | — |
| Locale | Sim (OIDC) | `openid profile` | `GET /v2/userinfo` | ⚠️ não mapeado no `getMe` | ❌ | baixo valor | opcional |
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
   após a troca de token e grava `{sub, name, picture, email, source,
   fetchedAt}` em `integration_connections.profile_snapshot` (nunca tokens).
2. Migration `20260914000000_linkedin_profile_snapshot.sql` adiciona
   `profile_snapshot jsonb` + `snapshot_synced_at timestamptz` (sem mudança de
   políticas RLS; escrita só por service_role). **Aplicação remota = ação
   humana** (governance).
3. UI (Settings) mostra o snapshot com proveniência e data; sem snapshot diz
   `indisponível` com o motivo.
4. O texto que prometia "sincronização de audiência e engajamento orgânico"
   foi substituído pela verdade do produto.

## 4. Pendências que este documento deixa explícitas

- Deploy da Edge Function e aplicação da migração (humanas).
- Reconexação OAuth real para provar o snapshot de ponta a ponta (humano,
  conta de dev confirmada).
- Verificação portal a portal das linhas ⚠️.
