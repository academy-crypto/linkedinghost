# Setup Supabase — instruções para o agente do IDE (Antigravity)

> Cola o bloco da secção **"PROMPT PARA O AGENTE"** no agente do Antigravity.
> O agente tem de usar a CLI `supabase` (o MCP é opcional) e **confirmar cada passo
> com output real** — nunca assumir sucesso (regra do PLR §4 e `docs/governance.md`).
>
> **Revisado a 2026-09-10 (auditoria de 5 especialidades, `DOC-02`).** As versões
> anteriores deste ficheiro descreviam o backend da Fase 2 (7 migrações, 2 Edge
> Functions, 12 testes pgTAP) como se fosse o estado actual: **são 24 migrações, 4 Edge
> Functions e 30 asserções pgTAP**, e uma parte do trabalho deixou de ser "aplicar o que
> está escrito" — há bugs abertos no próprio SQL/contrato (`LINK-01`, `AI-01`, `QUOTA-01`).

---

## Contexto do projeto (o agente deve ler estes ficheiros)

Repositório: `C:\Dev\ghost-profile-linkedin_v1`
Remote: `https://github.com/academy-crypto/linkedinghost.git` · Projeto Supabase: `grpxjyubijnueirmoinp` (identificador público, versionado em `supabase/config.toml:5`)

Estado real do lado Supabase (medido, não declarado): o schema está **aplicado em
produção e alinhado com a linhagem do repositório** desde o ciclo SCHEMA-01 (24/24
migrações, `docs/issue-tracker.md`). O que **não** está feito: deploy das 4 Edge
Functions (SEC-02/PUB-01), segredos no painel, e validação de fluxo real (login cloud,
OAuth LinkedIn). Existem bugs funcionais versionados que este documento **não** resolve:
ver `docs/auditoria-2026-09-10-recomendacoes.md`.

### Origem, por grupo (não por ficheiro individual — são 24)

| Ficheiro / grupo | O que contém |
|---|---|
| `supabase/migrations/20260101000000_base_workspaces.sql` | `workspaces`, `workspace_members`, helper `is_workspace_member` (security definer, `search_path` fixo), trigger que cria o membro owner, RLS base |
| `20260102000000` … `20260107000000` | `story_bank_items`, `story_suggestions`, `redaction_rules`, `keyword_profiles`, `reference_documents`, `content_items`/`content_versions`/`content_gate_results` + **trigger RF-03**, `calendar_entries`, `contacts`, `ai_runs`, `integration_connections`, `subscriptions`, `audit_events` |
| `20260109000000`, `20260111000000` | `maturity_snapshots`, `post_engagements` |
| `20260830*`, `20260831*` (4 ficheiros) | contact tier/phase, engagement quality, campos OAuth em `integration_connections` (`oauth_state`, `code_verifier`), operações extras em `ai_runs`, LinkedIn/SSI em contactos |
| `20260901000000_security_hardening.sql` | CHECK de `ai_runs.operation` com 11 valores (**substituído** 5 dias depois pela `20260906000000`), RPCs do Vault com `execute` revogado, endurecimento vários |
| `20260902000000` … `20260906000000` | `leads`, billing, `scheduled_publish` (`published_at`/`publish_error` em `calendar_entries`), `media_items`, billing RBAC + `credit_transactions` + `is_workspace_approver` |
| `20260906500000_contacts_priority.sql` | **renomeado** de `20260108000000` (ver SCHEMA-01). Não é idempotente (`add column` sem `if not exists`) — depende de nunca ter sido aplicado com o nome antigo no mesmo ambiente |
| `20260907000000_contacts_priority_align_domain.sql` | alinha `contacts.priority` da DB ao domínio `{high,medium,low}` (mapeia `standard`→`medium`, `critical`→`high`) — CRM-01 |
| `20260908000000_workspace_quota.sql` | `ai_quota_monthly_tokens` / `ai_quota_used_tokens` em `workspaces` — DATA-02 |
| `20260909000000_workspace_select_owner.sql` | policy de SELECT de `workspaces` passa a incluir `or owner_id = auth.uid()` — RLS-01 |
| `supabase/seed.sql` | sem dados (o onboarding cria os dados) |
| `supabase/tests/database/00_test_helpers.sql` + `rls.test.sql` | pgTAP: **30 asserções** (isolamento RLS + RF-03). **Não** cobre: quota, select-owner (RLS-01), `ai_runs.operation`, nem as renomeações |
| `supabase/functions/{ai-gateway,linkedin-oauth-callback,notify,linkedin-publish}/index.ts` | 4 Edge Functions Deno. ⚠ **nenhum tsconfig do workspace as inclui e não há job `deno check` na CI** → não são verificadas por tipo (TEST-02) |
| `supabase/config.toml` | projeto ligado; ⚠ **sem** secção `[functions.*]` → ver `docs/deploy.md` §4 (assimetria `verify_jwt` dev/prod, DEPLOY-03) |

Regras de segurança que NÃO podem ser quebradas (PLR §4, `docs/governance.md`):
1. Toda a tabela tem RLS com teste positivo **e** negativo.
2. Nenhum `ContentItem` `ready` sem `ContentGateResult` aprovado (RF-03).
3. Chaves de IA/integração só server-side (secrets do projeto; nunca no cliente/bundle/docs/logs).
4. OAuth LinkedIn com `state` persistido (CSRF) e token no Supabase Vault.

---

## PROMPT PARA O AGENTE (cola tudo isto)

```
Estás a preparar/validar o backend Supabase do projeto "Ghost Profile LinkedIn" no
repositório C:\Dev\ghost-profile-linkedin_v1. Usa a CLI `supabase` (login + link) e
confirma cada passo com o output real antes de avançar. Se um passo falhar e não
souberes resolver, PARA e reporta o erro exacto em vez de contornar.

## Ordem de execução

### 1. Ligar o projeto
1.1. `supabase login`, depois `supabase link` DENTRO do repositório (o estado fica em
     supabase/.temp/, que é gitignored). Confirma com `supabase migration list --linked`.
1.2. Não alteres project_id: já é o ref real (supabase/config.toml:5).

### 2. Aplicar as migrações (24 ficheiros, por ordem lexicográfica)
2.1. `supabase db push --linked` (a partir do repo, NUNCA da pasta home — foi a causa
     do incidente de reset registado em SCHEMA-01).
2.2. Confirma com `supabase migration list --linked` que Local = Remote para os 24.
2.3. Verifica: 22 tabelas em public, todas com RLS activo; função
     public.is_workspace_member existe; trigger RF-03 (content_items "ready" sem gate
     aprovado) existe; workspaces tem ai_quota_monthly_tokens/ai_quota_used_tokens.
2.4. Gera tipos para comparação com o domínio: `supabase gen types typescript --linked`
     (sem Docker isto funciona; guarda a saída para diff — não a comites sem revisão).

### 3. Testes de base de dados (pgTAP)
3.1. `supabase test db` — EXIGE Docker. Sem Docker, corre na CI (job db-tests).
3.2. São 30 asserções. Se alguma falhar, corrige e volta a correr. Não declares
     "testes aprovados" sem o output.

### 4. Auth (RF-01)
4.1. Provider Email/Password activo.
4.2. Auth → URL Configuration: as portas da app são 1420 (dev, vite.config.ts:16) e
     4173 (e2e, playwright.config.ts:25). O config.toml local tem 127.0.0.1:3080 em
     site_url e additional_redirect_urls — está errado (ver docs/deploy.md §5, DEPLOY-04):
     corrige para http://127.0.0.1:1420 e http://localhost:1420 e adiciona os domínios
     Vercel (preview e produção) que vão servir a SPA.
4.3. Para contas de teste, criar no dashboard com Auto Confirm (o signUp é bloqueado
     pelo rate-limiter — ver DEPLOY-01).

### 5. Deploy das 4 Edge Functions + secrets
5.1. ai-gateway --no-verify-jwt; secrets AI_PROVIDER_API_KEY, AI_MODEL, AI_BASE_URL.
5.2. notify --no-verify-jwt; secrets RESEND_API_KEY, RESEND_FROM.
5.3. linkedin-publish --no-verify-jwt.
5.4. linkedin-oauth-callback --no-verify-jwt; secrets LINKEDIN_CLIENT_ID,
     LINKEDIN_CLIENT_SECRET. Redirect URI no app LinkedIn:
     <SUPABASE_URL>/functions/v1/linkedin-oauth-callback.
5.5. Antes de fazer deploy, LER docs/auditoria-2026-09-10-recomendacoes.md: as issues
     LINK-01 (coluna token_expires_at inexistente / ninguém cria a linha de
     integration_connections), AI-01 (operation fora do enum consome o provedor sem cobrar
     quota — o CHECK das 14 operações JÁ está alinhado pela 20260906000000:99-109, a
     alegação contrária foi refutada), AI-03 (versões de prompt por operação não são usadas
     no runtime) e QUOTA-01 (o cliente escreve a própria quota) afectam o que estas funções
     vão fazer em produção. Não "valides" um fluxo sabidamente partido.

### 6. Verificação final
6.1. Resumo com output real: migrações 24/24 local=remote, pgTAP X/X, RLS por tabela,
     4 funções deployed, secrets definidos (sem imprimir valores).
6.2. Criar/preencher .env.local a partir de docs/deploy.md §2 (VITE_SUPABASE_URL,
     VITE_SUPABASE_ANON_KEY; opcional VITE_LINKEDIN_CLIENT_ID, VITE_DEMO_MODE).

## Regras absolutas
- NÃO desactivas RLS em nenhuma tabela. NÃO removes o trigger RF-03.
- NÃO reescreves migrações já aplicadas (crias novas).
- NÃO imprimis chaves/secrets em claro na resposta nem em ficheiros.
- NÃO corres `supabase db reset --linked` sem aprovação humana explícita (destrutivo;
  não há backup — ver SCHEMA-01).
- NÃO usas scraping/automação de browser para o LinkedIn (ADR-004).
```

---

## Notas para o utilizador

1. **O que este prompt faz**: liga o projeto, aplica/confirma as 24 migrações, corre o
   pgTAP (30 asserções, exige Docker ou CI), configura Auth para os domínios web, faz
   deploy das 4 Edge Functions com os respetivos secrets e produz o `.env.local`.
2. **Antes de correr**: precisas de `AI_PROVIDER_API_KEY`, `AI_MODEL`,
   `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` e `RESEND_API_KEY`. Sem eles, tudo o
   resto pode avançar.
3. **Depois de correr**: valida os itens da checklist de `docs/deploy.md` §6 (login com
   conta do dashboard, segundo dispositivo, módulo Architect, ligação LinkedIn).
4. Se quiseres **primeiro sem IA/LinkedIn/Resend** (só Auth + BD + RLS + sync), salta o
   passo 5 — o resto fica funcional, mas o modo demo da app continua a não precisar de
   cloud nenhuma (`VITE_DEMO_MODE=true`).
