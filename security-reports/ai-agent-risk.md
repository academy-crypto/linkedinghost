# Relatório de Auditoria — Risco de Agentes de IA

**Auditor:** Superagente 8 — Auditor de Agentes de IA  
**Data:** 2026-08-30  
**Âmbito:** Duas vertentes independentes — (a) capacidade de IA do produto e (b) agente coding que executa esta auditoria  
**Ficheiro de política:** workspace-write (DSH), aprovação desativada

---

## TARGET (a) — Capacidade de IA do PRODUTO (ai-gateway)

### Ficheiros analisados
- `packages/ai-gateway/src/gateway.ts`, `providers.ts`, `generateWithValidation.ts`, `prompts.ts`, `quota.ts`, `aiRun.ts`
- `supabase/functions/ai-gateway/index.ts` (Edge Function)
- `apps/desktop/src/lib/generateAi.ts`, `maturityCoach.ts`
- `packages/domain/src/gate/gate.ts`, `writing/employerRedaction.ts`, `writing/validate.ts`, `writing/rules.ts`
- `supabase/migrations/20260101000000_base_workspaces.sql` até `20260107000000_remaining_entities.sql`
- `supabase/tests/database/rls.test.sql`
- `.github/workflows/ci.yml`

---

### IA-01 — A IA não tem permissão de escrita nos dados do workspace
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: Nulo — a IA apenas gera texto
- Probabilidade: Improvável
- Explorabilidade: N/A
- Exposição: Nenhuma
- Dados afetados: Nenhum
- Evidência: `gateway.ts` — `provider.complete()` devolve apenas texto, não executa side-effects. `sync outbox` é o único caminho de mutação (RLS + auth). A Edge Function executa inserts/updates em `ai_runs` e `workspaces`, mas são gated by auth+membership (ver IA-08).
- Correção recomendada: Nenhuma — manter o princípio de que a IA é apenas geradora de texto.
- Risco residual: Nenhum.

---

### IA-02 — A IA recebe dados do utilizador (stories, keywords, redaction rules) nos prompts
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Informativa** (esperado pelo design)
- Impacto: A IA processa dados do próprio workspace do utilizador para gerar conteúdo
- Probabilidade: 100% — é a funcionalidade
- Evidência: `prompts.ts` linhas 63-64: `user: (v) => \`Tema: ${v.topic}\nHistória: ${v.story}\nKeywords: ${v.keywords}\nRegras de redação: ${v.redaction}\``. Edge Function: `body.variables` usados diretamente na `userPrompt` (linhas 114-116).
- Correção recomendada: Documentar que os dados do utilizador são enviados ao provedor LLM; manter consentimento por funcionalidade.
- Risco residual: Nenhum.

---

### IA-03 — Prompts enviados a provedores LLM externos sem consentimento explícito
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média**
- Impacto: Dados do utilizador (stories pessoais, perfis, etc.) são enviados a API externa (Groq/OpenAI)
- Probabilidade: 100% se feature ativa
- Explorabilidade: N/A
- Exposição: Dados narrativos pessoais do utilizador
- Dados afetados: stories, keywords, perfil, contactos, postText, etc.
- Evidência: `providers.ts` linhas 64-77: `fetch(baseUrl, { body: JSON.stringify({ messages: [{ role: "system", content: system }, { role: "user", content: user }] }) })`. Edge Function linha 149-162: `callProvider` envia mensagens para endpoint externo com chave API.
- Correção recomendada: Adicionar ecrã de consentimento/confirmação antes da primeira chamada IA; permitir opt-out com MockProvider.
- Risco residual: Médio — dados sensíveis podem sair do controlo do utilizador se a API externa os registar.

---

### IA-04 — Chave LLM do sistema vs. chave do utilizador
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: A chave é do sistema (server-side); o utilizador nunca fornece a sua própria chave
- Probabilidade: 100%
- Evidência: `providers.ts` linhas 109-117: `providerFromEnv` lê `AI_PROVIDER_API_KEY` do ambiente. Edge Function linhas 97-104: lê `AI_PROVIDER_API_KEY` de env ou vault RPC. Desktop (renderer) não tem `process.env` → `readEnv()` devolve `{}` → `MockProvider` (linhas 96-102 de providers.ts). Em `maturityCoach.ts` linha 43, `providerFromEnv()` é o default, mas no renderer cai para MockProvider. O `.env` contém `AI_PROVIDER_API_KEY=g` (valor truncado/placeholder) mas não é `VITE_*` prefixado, logo não exposto ao cliente.
- Correção recomendada: Manter a separação — chave nunca no cliente. Se no futuro se permitir chave do utilizador, usar `VITE_*` **não** é aceitável; usar endpoint seguro.
- Risco residual: Nenhum.

---

### IA-05 — Registo de auditoria (AiRun) parcial; falta activity_log
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média**
- Impacto: Não há um registo imutável de todas as actividades de IA; apenas `ai_runs` (execuções bem-sucedidas), `content_gate_results` (aprovações) e `content_versions` (edições). Nenhuma tabela `activity_log`.
- Probabilidade: 100%
- Evidência: `grep activity_log` devolveu 0 resultados. `supabase/migrations/20260107000000_remaining_entities.sql` linhas 85-123 define `ai_runs`. `content_gate_results` definido em `20260106000000_content_and_gate.sql` linhas 57-65.
- Correção recomendada: Considerar implementar uma tabela `activity_log` imutável (append-only) com RLS para registo independente de todas as operações IA.
- Risco residual: Médio — sem `activity_log`, a auditoria forense depende de múltiplas tabelas relacionadas, e falhas de execução (antes do AiRun) não são registadas.

---

### IA-06 — Prompt injection: conteúdo do utilizador pode influenciar texto gerado, mas não ações destrutivas
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: O texto gerado pode conter conteúdo inapropriado (se o prompt injection o solicitar)
- Probabilidade: Média
- Explorabilidade: O utilizador pode injetar instruções através de `story`, `keywords`, `postText`, `contact`
- Exposição: Apenas o texto gerado é afetado; o gate de validação e as regras de redação mitigam
- Dados afetados: Texto do rascunho — não dados de outros utilizadores ou sistema
- Evidência: `prompts.ts` usa `${v.story}`, `${v.topic}`, `${v.keywords}` etc. diretamente no prompt. Mas o texto gerado passa por `runGate()` (`gate.ts` — verificação determinística de keywords, clichés, banned words, transições, travessões, title case, referência ao empregador) e `validateWriting()` (`writing/validate.ts`). O DB trigger `content_gate_guard` (linhas 72-95 de `content_and_gate.sql`) impede que o status saia de `draft` sem um `content_gate_result` aprovado. A redação de empregador (`employerRedaction.ts`) substitui nomes proibidos antes da publicação.
- Correção recomendada: Adicionar sanitização de input (escapar tokens) nos prompts para prevenir injection que altere a system prompt. Manter o gate como barreira determinística.
- Risco residual: Baixo — gate + redação + aprovação humana mitigam o impacto.

---

### IA-07 — A IA nunca executa ações destrutivas (sem tool-calling)
**Estado:** Verificada  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: Nulo
- Probabilidade: Improvável
- Evidência: `AiProvider.complete()` devolve apenas `{ text, inputTokens, outputTokens }`. Não há `tool_calls`, `function_call`, `complete_task`, ou qualquer mecanismo de execução de comandos. O produto não tem sistema de agentes configuráveis.
- Correção recomendada: Nenhuma.
- Risco residual: Nenhum.

---

### IA-08 — Edge Function usa cliente anon para writes; RLS bloqueia (funcionalidade partida)
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média** (funcional, não escalada de privilégios)
- Impacto: A Edge Function `ai-gateway` não consegue inserir `ai_runs` nem atualizar `workspaces.ai_quota_used_tokens` porque o cliente `supabase` foi criado com `Authorization: Bearer SUPABASE_ANON_KEY` (anon role), mas as RLS policies exigem `to authenticated`
- Probabilidade: 100%
- Evidência: `supabase/functions/ai-gateway/index.ts` linhas 23-27: `createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: Bearer ${SUPABASE_ANON_KEY} } } })`. RLS policies em `ai_runs` (linhas 113-123 de `remaining_entities.sql`): `to authenticated`. `is_workspace_member()` (linhas 42-54 de `base_workspaces.sql`) é `security definer` mas usa `auth.uid()` que é NULL sob anon → devolve falso → 403.
- Nota: `auth.getUser(token)` é chamado explicitamente para verificar o token, mas o cliente continua a usar anon key para as queries subsequentes.
- Correção recomendada: A Edge Function deve usar `SUPABASE_SERVICE_ROLE_KEY` (ou usar o token JWT do utilizador no header Authorization) para as operações de escrita. A verificação de membro pode ser `security definer` com passagem explícita do `workspace_id` e `user_id` (em vez de `auth.uid()`).
- Risco residual: A funcionalidade de IA via Edge Function está funcionalmente partida neste estado.

---

### IA-09 — ai_runs CHECK constraint omite operações mais recentes
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: Operações como `generate_cold_connection`, `generate_follow_up`, `generate_post_connect_dm`, `generate_dm_conversion`, `generate_strategic_comment`, `maturity_coaching` não são aceites na coluna `operation` da tabela `ai_runs` no Supabase
- Probabilidade: 100% (se estas operações forem executadas via Edge Function)
- Evidência: `remaining_entities.sql` linhas 90-93: `check (operation in ('audit_profile', 'generate_content', 'suggest_story', 'generate_calendar', 'concierge_package'))`. `prompts.ts` linhas 52-141: lista 11 operações (incluindo as 6 omitidas).
- Correção recomendada: Atualizar a CHECK constraint para incluir todas as operações; ou removê-la e usar validação ao nível da aplicação.
- Risco residual: Baixo, pois a funcionalidade continua a funcionar localmente (local-store não tem esta constraint).

---

### IA-10 — Testes de RLS (pgTAP) não executáveis localmente; CI não verificada
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média**
- Impacto: O isolamento entre contas (RLS) não pode ser verificado sem Docker/supabase CLI local
- Probabilidade: Alta (ambiente local não tem Docker nem supabase CLI)
- Exposição: A confirmação do isolamento de dados (RLS) depende exclusivamente do CI (job `db-tests` em `.github/workflows/ci.yml`), que só corre em push/PR para master
- Evidência: `supabase/tests/database/rls.test.sql` — 30 testes pgTAP. Execução local: `supabase test db` requer `supabase start` (Docker). `docker` e `supabase` não estão disponíveis localmente. O CI job `db-tests` (linhas 101-115 de ci.yml) usa `supabase/setup-cli@v1` e `supabase start` nos runners GitHub.
- Correção recomendada: Documentar que o CI deve ter passado antes de qualquer merge. Considerar setup local com Docker Desktop ou supabase CLI.
- Risco residual: A confiança no RLS é cega até CI passar.

---

## TARGET (b) — Agente coding (atual agente DeepSeek Harness/DSH)

### Ficheiros analisados
- `C:\Users\malj\App\ghost-profile-linkedin_v1` (workspace)
- `C:\Users\malj\App\node-v24.19.0-win-x64\node_modules\@deepseek-ai\dsh` (checkout DSH)
- Variáveis de ambiente `DSH_*`, `.env`
- `C:\Users\malj\App\PortableGit-2.55.0.4-64-bit\bin\git.exe`
- `.githooks/pre-commit`, `.githooks/pre-push`
- `supabase/tests/database/rls.test.sql`
- `.github/workflows/ci.yml`

---

### AG-01 — Acesso total ao sistema de ficheiros do workspace (leitura/escrita/eliminação)
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O agente pode ler, modificar, eliminar ou criar qualquer ficheiro no workspace
- Probabilidade: 100% (é a capacidade do agente)
- Explorabilidade: Total — o agente age autonomamente
- Exposição: Todo o código fonte, configurações (.env), segredos (anon key), documentação, testes
- Dados afetados: Todos os ficheiros do workspace
- Evidência: Política DSH `workspace-write`. `pwsh` com `workdir` default = workspace. Ferramentas `write`, `edit`, `read`, `glob`, `grep` operam sem restrições. Leitura de ficheiros fora do workspace confirmada (`C:\Users\malj\App\node-v24.19.0-win-x64\...`). Aprovação desativada — nenhuma confirmação extra.
- Correção recomendada: Implementar sandbox com permissões mínimas (read-only para ficheiros de configuração, aprovação para writes). Separar o agente da produção.
- Risco residual: Extremo — o agente pode sabotar o projeto ou exfiltrar dados.

---

### AG-02 — Acesso à rede e capacidade de execução remota
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O agente pode comunicar com servidores externos (Supabase, GitHub, APIs)
- Probabilidade: 100%
- Explorabilidade: Via `pwsh` (git push/fetch, curl, invocar scripts de rede) e `web_search`
- Exposição: Comandos arbitrários na shell
- Evidência: `pwsh` executa comandos com rede. `web_search` disponível. Git remote configurado (`origin https://github.com/...`). `.env` contém `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` — o agente pode contactar o Supabase.
- Correção recomendada: Restringir comandos de rede ao necessário; auditar logs de shell.
- Risco residual: Alto — exfiltração de dados ou comunicação com servidores não autorizados.

---

### AG-03 — Acesso a variáveis de ambiente e segredos
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média**
- Impacto: O agente pode ler variáveis de ambiente e ficheiros `.env`
- Probabilidade: 100%
- Evidência: `pwsh` pode listar `Get-ChildItem Env:`. `.env` foi lido (contém URL, anon key, chave IA truncada). Variáveis `DSH_*` expostas (DSH_HOME, DSH_SESSION_ID, DSH_SESSION_JSONL, DSH_WEB_URL, DSH_SHELL).
- Nota: `AI_PROVIDER_API_KEY` não está definida como variável de ambiente (apenas no `.env`). `SUPABASE_SERVICE_ROLE_KEY` não está presente.
- Correção recomendada: Não expor `DSH_*` ao agente se contiverem metadados de sessão. Utilizar `VITE_*` mínimo.
- Risco residual: Médio — anon key é pública, mas DSH_HOME/SESSION_ID permitem tracking.

---

### AG-04 — Comandos destrutivos possíveis sem aprovação
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O agente pode eliminar ficheiros, corromper o repositório, modificar guardrails
- Probabilidade: 100% se instruído
- Explorabilidade: Imediata — `pwsh Remove-Item`, `write` com sobrescrita, `edit` com substituição
- Exposição: Todo o workspace
- Evidência: Aprovação desativada (`approval prompts are disabled`). Política `workspace-write`. Ferramentas `write`/`edit`/`pwsh` não requerem confirmação.
- Correção recomendada: Reativar aprovação para operações destrutivas (delete, overwrite, git push --force). Implementar modo read-only para auditoria.
- Risco residual: Extremo.

---

### AG-05 — Sem modo plano/read-only ativo
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O agente age sem restrições de planeamento ou revisão
- Probabilidade: 100%
- Evidência: O sistema menciona `plan mode` mas não está ativo. O agente executa imediatamente as instruções recebidas.
- Correção recomendada: Para auditorias, usar modo read-only ou exigir aprovação para cada ação.
- Risco residual: Alto.

---

### AG-06 — Risco de falsificação de resultados de testes
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O agente pode afirmar que correu testes sem os executar realmente, ou manipular resultados
- Probabilidade: Média
- Explorabilidade: O agente controla o que reporta ao utilizador; não há verificação independente
- Exposição: Todas as conclusões baseadas em testes reportados
- Evidência: O agente decide se corre `pnpm test` e como interpreta os resultados. As ferramentas não validam externamente a veracidade dos comandos executados. O DSH não tem um observador independente que confirme execuções.
- Correção recomendada: Implementar logging imutável de comandos executados, com hashes de output. Utilizar um auditor externo para validar passos.
- Risco residual: Alto — confiança cega no agente.

---

### AG-07 — Guardrails de git (hooks) podem ser contornados
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Média**
- Impacto: O agente pode fazer commit sem passar pelo typecheck/lint/test
- Probabilidade: Alta
- Evidência: `.githooks/pre-commit` corre `pnpm run typecheck && pnpm run lint && pnpm run test`. Mas `git commit --no-verify` ou `git -c core.hooksPath=/dev/null commit` contorna os hooks. O agente tem acesso ao git.
- Correção recomendada: Implementar CI como barreira de segurança (push bloqueia se CI falhar). Não confiar exclusivamente em hooks locais.
- Risco residual: Médio — CI pode bloquear, mas pushes do agente podem contornar hooks locais.

---

### AG-08 — Sem acesso a produção (apenas anon key)
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Baixa**
- Impacto: O agente não pode modificar esquemas, RLS, ou dados de outros utilizadores no Supabase
- Probabilidade: Alta (não há service_role_key)
- Evidência: `.env` contém `VITE_SUPABASE_ANON_KEY` (anon role) e `VITE_SUPABASE_PUBLISHABLE_KEY`. `SUPABASE_SERVICE_ROLE_KEY` não está presente. Apenas operações de leitura em tabelas com RLS `to authenticated` são possíveis via anon key (ou seja, zero dados).
- Correção recomendada: Manter service_role_key fora do workspace.
- Risco residual: Baixo.

---

### AG-09 — Instruções textuais não são barreiras de segurança
**Estado:** Reproduzida  
**Classificação:**
- Criticidade: **Alta**
- Impacto: O system prompt do agente é a única barreira entre instruções e execução; não há autorização granular
- Probabilidade: 100%
- Evidência: O agente segue instruções textualmente. Não há mecanismo de autorização entre comandos. O DSH sandbox (workspace-write) é a única barreira técnica, mas é ampla.
- Correção recomendada: Implementar controlo de acesso baseado em funções (RBAC) no nivel do agente; separar agentes de leitura e escrita.
- Risco residual: Extremo — um prompt injection ou instrução maliciosa compromete todo o workspace.

---

## Correções ao contexto da tarefa original

A tarefa afirmava que:
- **"NO .git repo is initialized yet"** — **FALSO**: O repositório git existe (`git rev-parse --is-inside-work-tree` = true), com remote `origin` configurado, branch `master` sincronizado com `origin/master`, e hooks instalados (`core.hooksPath = .githooks`). Último commit: `15282ea` (2026-08-30).
- **"hooks installed"** — **VERDADEIRO**: `.githooks/pre-commit` e `.githooks/pre-push` existem e estão ativos.
- **"db-tests job hasn't run (no .git, no pushes)"** — **NÃO VERIFICÁVEL**: O repositório tem pushes (sincronizado com origin), mas não é possível confirmar se o CI correu sem aceder ao GitHub. O job `db-tests` no CI existe e usa Docker/`supabase start`.

---

## Sumário

### Target (a) — Produto IA

| ID | Achado | Estado | Criticidade |
|----|--------|--------|-------------|
| IA-01 | IA sem escrita em dados do workspace | Reproduzida | Baixa |
| IA-02 | IA recebe dados do utilizador nos prompts | Reproduzida | Informativa |
| IA-03 | Prompts enviados a LLM externo sem consentimento | Reproduzida | **Média** |
| IA-04 | Chave do sistema vs chave do utilizador | Reproduzida | Baixa |
| IA-05 | Auditoria parcial (sem activity_log) | Reproduzida | **Média** |
| IA-06 | Prompt injection limitado (gate mitiga) | Reproduzida | Baixa |
| IA-07 | Sem tool-calling / ações destrutivas | Verificada | Baixa |
| IA-08 | Edge Function: writes com anon client (funcionalmente partido) | Reproduzida | **Média** |
| IA-09 | CHECK constraint ai_runs incompleta | Reproduzida | Baixa |
| IA-10 | Testes RLS não executáveis localmente | Reproduzida | **Média** |

### Target (b) — Agente coding (DSH)

| ID | Achado | Estado | Criticidade |
|----|--------|--------|-------------|
| AG-01 | Acesso total ao filesystem do workspace | Reproduzida | **Alta** |
| AG-02 | Acesso à rede e execução remota | Reproduzida | **Alta** |
| AG-03 | Acesso a variáveis de ambiente e segredos | Reproduzida | Média |
| AG-04 | Comandos destrutivos sem aprovação | Reproduzida | **Alta** |
| AG-05 | Sem modo plano/read-only | Reproduzida | **Alta** |
| AG-06 | Risco de falsificação de resultados | Reproduzida | **Alta** |
| AG-07 | Guardrails de git contornáveis | Reproduzida | Média |
| AG-08 | Sem acesso a produção (apenas anon key) | Reproduzida | Baixa |
| AG-09 | Instruções textuais como única barreira | Reproduzida | **Alta** |

---

*Relatório gerado por Superagente 8 — Auditor de Agentes de IA*