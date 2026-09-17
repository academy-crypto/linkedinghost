# Setup Supabase — instruções para o agente do IDE (Antigravity)

> Cola o bloco da secção **"PROMPT PARA O AGENTE"** no agente do Antigravity.
> O agente tem o **MCP do Supabase já instalado e ligado à conta** — deve usar
> as ferramentas `mcp__supabase__*` para executar cada passo e confirmar o
> resultado antes de avançar (nunca assumir sucesso).

---

## Contexto do projeto (o agente deve ler estes ficheiros)

Repositório: `C:\Users\malj\App\ghost-profile-linkedin_v1`

O lado Supabase já está **100% escrito e testado** no repositório — falta apenas
aplicá-lo ao projeto cloud da conta. Ficheiros de origem:

| Ficheiro | O que contém |
|---|---|
| `supabase/migrations/20260101000000_base_workspaces.sql` | `workspaces`, `workspace_members`, helper `is_workspace_member`, RLS |
| `supabase/migrations/20260102000000_story_bank_items.sql` | `story_bank_items`, `story_suggestions` (idempotência persistida) |
| `supabase/migrations/20260103000000_redaction_rules.sql` | `redaction_rules` |
| `supabase/migrations/20260104000000_keyword_profiles.sql` | `keyword_profiles` |
| `supabase/migrations/20260105000000_reference_documents.sql` | `reference_documents` |
| `supabase/migrations/20260106000000_content_and_gate.sql` | `content_items`, `content_versions`, `content_gate_results` + **trigger RF-03** (ContentItem só `ready` com gate aprovado) |
| `supabase/migrations/20260107000000_remaining_entities.sql` | `calendar_entries`, `contacts`, `ai_runs`, `integration_connections`, `subscriptions`, `audit_events` — todas com RLS |
| `supabase/migrations/20260919100000_workspace_voice_and_profile.sql` | **Fase 2**: colunas `workspaces.voice` e `workspaces.profile` (JSONB). A voz deixa de ser local ao browser e passa a ser dado do workspace, lido server-side pelo `ai-gateway` |
| `supabase/migrations/20260919110000_workspace_evidence.sql` | **Fase 2**: `workspace_evidence` — banco de evidências e métricas próprias, com as 4 policies de RLS. Fonte de verdade dos números que o conteúdo pode afirmar |
| `supabase/seed.sql` | Sem dados (o onboarding cria os dados) |
| `supabase/tests/database/rls.test.sql` | Testes pgTAP (isolamento positivo/negativo de RLS + RF-03). Contagem actual: `select plan(49)`, declarada no topo do ficheiro |
| `supabase/functions/ai-gateway/index.ts` | Edge Function IA (auth JWT + quota antes do 1.º token) |
| `supabase/functions/linkedin-oauth-callback/index.ts` | Edge Function OAuth LinkedIn (state CSRF + token no Vault) |
| `supabase/config.toml` | `project_id = "ghost-profile-linkedin_v1"` — precisa de ser ajustado ao project ref real |

Regras de segurança que NÃO podem ser quebradas (PLR secção 4):
1. Toda tabela tem RLS com teste positivo E negativo.
2. Nenhum ContentItem `ready` sem `ContentGateResult` aprovado (RF-03).
3. Chaves de IA/integração só server-side (secrets do projeto, nunca no cliente).
4. OAuth LinkedIn com `state` persistido (CSRF) e token no Supabase Vault.

---

## PROMPT PARA O AGENTE (cola tudo isto)

```
Estás a preparar o backend Supabase do projeto "Ghost Profile LinkedIn" no
repositório C:\Users\malj\App\ghost-profile-linkedin_v1. Usa OBRIGATORIAMENTE
as ferramentas do MCP do Supabase (mcp__supabase__*) para cada passo. Lê os
ficheiros listados em "Contexto do projeto" (acima) antes de agir. Confirma o
sucesso de cada passo com a ferramenta MCP antes de avançar para o seguinte.

## Ordem de execução

### 1. Ligar o projeto
1.1. Usa o MCP para listar os teus projetos Supabase e escolher/confirmar qual
     vai receber este backend (ou criar um novo projeto dedicado, ex:
     "ghost-profile-linkedin").
1.2. Lê supabase/config.toml e atualiza `project_id` para o project ref real
     (o formato atual "ghost-profile-linkedin_v1" é um placeholder local).
1.3. Liga o repositório ao projeto escolhido.

### 2. Aplicar as migrações (7 ficheiros, por ordem)
Aplica cada ficheiro de supabase/migrations/ por ordem numérica:
  20260101000000 → 20260102000000 → 20260103000000 → 20260104000000 →
  20260105000000 → 20260106000000 → 20260107000000
Depois de aplicar, verifica com o MCP:
- Que as tabelas existem no schema public (workspaces, workspace_members,
  story_bank_items, story_suggestions, redaction_rules, keyword_profiles,
  reference_documents, content_items, content_versions, content_gate_results,
  calendar_entries, contacts, ai_runs, integration_connections, subscriptions,
  audit_events, workspace_evidence).
- Que TODAS as tabelas têm RLS ativo (alter table ... enable row level security)
  e pelo menos uma política.
- Que a função public.is_workspace_member(workspace_id) existe.
- Que o trigger que bloqueia ContentItem "ready" sem gate aprovado existe.

### 3. Rodar os testes de RLS (pgTAP)
3.1. Executa supabase/tests/database/rls.test.sql contra a base de dados.
3.2. Os testes declarados em `select plan(N)` no topo do ficheiro (49 à data da
     Fase 2) devem passar — inclui isolamento positivo/negativo de RLS para
     contactos, calendar_entries, ai_runs, workspace_evidence e RF-03. Se algum
     falhar, corrige e volta a correr até estarem verdes.

### 4. Configurar Auth (Supabase Auth, RF-01)
4.1. Ativa o provider Email/Password (sign-up e sign-in).
4.2. Define site_url / redirect URLs em supabase/config.toml para:
     - http://127.0.0.1:3080 (dev/E2E da app)
     - http://localhost:3080
     - o URL do build desktop/web quando aplicável
4.3. Confirma que as políticas RLS existentes usam auth.uid() /
     is_workspace_member — ou seja, que um utilizador autenticado só vê os
     dados dos workspaces de que é membro.

### 5. Deploy das Edge Functions
5.1. supabase/functions/ai-gateway:
     - Faz deploy (supabase functions deploy ai-gateway --no-verify-jwt, pois a
       verificação de JWT é feita dentro da função).
     - Define os secrets do projeto: AI_PROVIDER_API_KEY (chave do provedor de
       IA, ex: OpenAI) e AI_MODEL (ex: gpt-4o-mini).
5.2. supabase/functions/linkedin-oauth-callback:
     - Faz deploy.
     - Define os secrets: LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET (da app
       LinkedIn Developer). O callback URI é
       <SUPABASE_URL>/functions/v1/linkedin-oauth-callback.
5.3. Confirma com o MCP que ambas as funções estão deployed e que os secrets
     ficaram definidos (nunca imprimir os valores em claro).

### 6. Verificação final e credenciais para o .env
6.1. Cria o ficheiro .env na raiz do repositório (respeitando .gitignore, que
     já ignora .env) com:
     VITE_SUPABASE_URL=<url do projeto>
     VITE_SUPABASE_ANON_KEY=<anon key pública>
     (opcional) SUPABASE_SERVICE_ROLE_KEY=<só para tooling local, nunca no
     bundle do cliente>
6.2. Confirma o estado final com um resumo: projeto ligado, 7 migrações
     aplicadas, 12 testes RLS verdes, Auth ativo, 2 Edge Functions deployed,
     secrets definidos, .env criado.

## Regras absolutas
- NÃO desativas RLS em nenhuma tabela.
- NÃO removes o trigger RF-03.
- NÃO imprimes chaves/secrets em claro na resposta.
- NÃO usas scraping/automação de browser para o LinkedIn (ADR-004).
- Se qualquer passo falhar e não souberes resolver, para e reporta o erro
  exato em vez de contornar.
```

---

## Notas para o utilizador

1. **O que este prompt faz**: cria/liga o projeto, aplica as 7 migrações, corre
   os 12 testes de RLS, ativa o Auth (email/password), faz deploy das 2 Edge
   Functions, define os secrets e gera o `.env`.
2. **Antes de correr**: tens de ter as chaves à mão — `AI_PROVIDER_API_KEY`
   (provedor de IA) e `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` (app
   LinkedIn Developer). Sem elas, o agente pode fazer tudo menos os secrets.
3. **Depois de correr**: avisa-me e eu verifico a integração com a app
   (login real, sync, testes E2E contra a cloud).
4. Se preferires **primeiro sem IA/LinkedIn** (só Auth + BD + RLS + sync),
   diz ao agente para saltar o passo 5 (Edge Functions) — tudo o resto fica.
