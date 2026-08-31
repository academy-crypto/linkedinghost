# Verificação Independente — Correcções da Auditoria de Segurança 2026-09-01

**Verificador independente:** agente de verificação dedicado (sem acesso de escrita ao código auditado)
**Data:** 2026-09 (mesma sessão da auditoria)
**Âmbito:** leitura de ficheiros + reprodução mental/análise estática + grep/validação de comandos. Não foram executados testes destrutivos nem modificados ficheiros.
**Limitações:** não foi possível correr `supabase test db` (Docker) nem `pnpm test`/Playwright neste ambiente de verificação; a validação dinâmica assenta em leitura estática, nos testes unitários já presentes no repositório (`authService.test.ts`, `rls.test.sql`) e em análise de caminhos alternativos.

**Nota transversal:** todas as correcções estão no *working tree* mas **ainda não commitadas** (git status: `M` nos ficheiros alterados, `??` na migração nova, em `docs/governance.md` e em `security-reports/`). Recomenda-se commitar num único PR com revisão antes do merge.

---

## [IA-08] Edge Function ai-gateway: operações RLS passam a usar o JWT do utilizador (userClient)

- **Estado:** PASS
- **Criticidade:** Alta (exposição/partidária de dados entre workspaces se RLS falhasse; funcionalidade partida se auth.uid() = NULL)
- **Arquivos analisados:** `supabase/functions/ai-gateway/index.ts`; migrações base `20260101000000_base_workspaces.sql` (RLS + `is_workspace_member`), `20260107000000_remaining_entities.sql` (RLS ai_runs/subscriptions/audit_events)
- **Teste de reprodução (pré-correção):** o client global era criado com `Authorization: Bearer ${SUPABASE_ANON_KEY}` (anon). Qualquer `rpc("is_workspace_member")` executado com esse client faz `auth.uid()` = NULL → a função `security definer` devolve `false` para todos → gateway rejeitava 403 sempre (funcionalidade partida); e se RLS alguma vez não filtrasse, um anon conseguiria ler/escrever dados de qualquer workspace.
- **Teste pós-correção (estático):**
  1. `userClient` criado na linha 80–82 com `global.headers.Authorization = Bearer ${token}` (token = JWT do utilizador extraído do pedido). Confirmado.
  2. `rpc("is_workspace_member")` (linha 85–86), `from("workspaces").select(...)` (92–96), `from("ai_runs").select` (106–111), `from("ai_runs").insert` (159), `from("workspaces").update` (175–178) — **todos** usam `userClient`. Confirmado.
  3. `adminClient` só é usado em `adminClient.rpc("get_vault_secret", ...)` (linhas 123 e 133). Confirmado — nenhuma operação de tabela/RPC RLS usa service_role.
  4. `SUPABASE_SERVICE_ROLE_KEY = Deno.env.get(...)` **sem** `?? SUPABASE_ANON_KEY` (linha 26); `adminClient` só é criado se a chave existir (linhas 40–42). Fallback removido. Confirmado (ver também BA-01a/S-11).
  5. Erros do provedor genericizados: `catch (err)` → `console.error` server-side + resposta `{ error: "provedor de IA indisponível" }` 502 (linhas 150–154). Nenhum detalhe interno (HTTP status, corpo, URL) chega ao cliente. Confirmado.
- **Rota alternativa analisada:**
  - *Anon ainda funciona?* Não. Com anon, `auth.uid()` = NULL; `is_workspace_member` devolve `false` (sem leak — apenas nega). As selects RLS devolvem zero linhas. Não há caminho em que o anon consiga dados.
  - *Chamar `is_workspace_member` directamente pelo cliente?* A função é `security definer` e continua exequível por anon/authenticated (não foi revogado o execute). Mas o predicado é `m.user_id = auth.uid()` — o utilizador não controla o argumento da identidade; anon → NULL → `false`. Sem oracle/leak.
  - *Idempotência/quota via outro client?* Tudo em `userClient`; um membro só vê os `ai_runs` do próprio workspace (RLS `is_workspace_member`).
- **Evidência:** linhas 78–82, 85–96, 106–111, 159, 175–178, 150–154 de `index.ts`; políticas RLS em `20260101000000_base_workspaces.sql` (linhas 84–102) e `20260107000000_remaining_entities.sql`; testes pgTAP `rls.test.sql` (isolamento alice/bob).
- **Risco residual (médio → CORRIGIDO em iteração seguinte):** a atualização de quota (`workspaces.update`) está sujeita à política `workspace_owner_update` (só owner, `owner_id = auth.uid()`). Um **membro não-owner** conseguiria invocar o gateway: a pré-verificação de quota lê a workspace (select permitido a membros), o provedor é chamado, o `ai_runs` é inserido, mas o `update` de quota falhava (não é owner) → 500. O token era consumido **sem ser contabilizado** — vetor de abuso de quota por membros.
- **Correção aplicada (pós-verificação):** a aplicação da quota passou a usar `adminClient` (service_role), a operação server-side correta para um contador insensível a owner/membro — o utilizador já foi autorizado nos passos 1–2 (JWT válido + `is_workspace_member`). Se `adminClient` não estiver configurado, a função devolve 500 (falha fechada) em vez de aplicar a quota. O registo `ai_runs` mantém-se em `userClient` (o membro vê o seu próprio run via RLS).
- **Próxima ação:** `workspaces.update` via service_role é aceitável por ser uma operação de servidor pós-autorização; alternativa futura mais fina é uma RPC `security definer` dedicada (com `revoke execute` de anon/authenticated) para contabilizar tokens.

---

## [AA-02] Demo mode só ativo com flag explícita (VITE_DEMO_MODE === "true")

- **Estado:** PASS
- **Criticidade:** Média (auto-login sem validação podia ativar demo silenciosamente em produção)
- **Arquivos analisados:** `apps/desktop/src/lib/authService.ts`, `apps/desktop/playwright.config.ts`, `apps/desktop/src/lib/authService.test.ts`, `apps/desktop/src/LoginPage.tsx`, `apps/desktop/src/lib/appState.ts`
- **Teste de reprodução (pré-correção):** sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`, `signIn` caía em demo com qualquer email/password — um build de produção sem cloud abria sessão local sem validação.
- **Teste pós-correção (estático):**
  1. `demoModeEnabled()` devolve `import.meta.env?.VITE_DEMO_MODE === "true"` (linha 34–36). Confirmado.
  2. `signIn`: sem config e sem demo → `{ user: null, error: "Sem Supabase configurado e modo demo desativado (VITE_DEMO_MODE=true)." }` (linhas 50–56). Confirmado.
  3. `signIn` com `VITE_DEMO_MODE=true` → devolve utilizador demo (`DEMO_USER_ID`, `demo: true`) (linhas 57–60). Confirmado.
  4. `playwright.config.ts` define `env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "", VITE_DEMO_MODE: "true" }` no `webServer` (linhas 33–37). Confirmado.
  5. Testes unitários `authService.test.ts` cobrem os 4 cenários (recusa sem demo, demo com flag, signUp demo recusado, cloud não cai em demo). Confirmado.
- **Rota alternativa analisada:**
  - *Bypass via `setUser` directo?* Sim — `setUser` é um setter Zustand e qualquer utilizador pode chamá-lo na consola. Mas isto é uma *client-side gate*: a segurança real é RLS + auth no servidor. A correção elimina o risco de a demo ser o fallback silencioso num build de produção.
  - *Toggle em runtime?* `VITE_DEMO_MODE` é compilado (import.meta.env) — não é mutável em runtime por um atacante.
  - *E se o build de produção incluir por engano `VITE_DEMO_MODE=true`?* A demo volta a abrir sessão local. Mitigação documental: `.env.example` define `VITE_DEMO_MODE=false` por omissão; recomenda-se um guardrail no CI que bloqueie builds com demo true + cloud ausente em produção.
- **Evidência:** `authService.ts` linhas 33–61; `authService.test.ts` (4 casos); `playwright.config.ts` linhas 33–37; `LoginPage.tsx` linha 100 (texto atualizado).
- **Risco residual (baixo):** gate é client-side; se um build de produção com demo ativa for distribuído, a demo fica possível. Depende do processo de build.
- **Próxima ação:** adicionar verificação no CI/build de produção que falhe se `VITE_DEMO_MODE=true` sem cloud configurada (ou bloquear o flag demo em builds de release).

---

## [AA-01/04] Política de password (mín. 8, lower+upper+digits) e confirmação de email

- **Estado:** PASS
- **Criticidade:** Média (password fraca / contas não verificadas)
- **Arquivos analisados:** `supabase/config.toml`
- **Teste de reprodução (pré-correção):** valores default/ausentes → passwords curtas ou sem complexidade; registo sem confirmação de email.
- **Teste pós-correção (estático):** confirmadas as linhas:
  - Linha 181: `minimum_password_length = 8`
  - Linha 184: `password_requirements = "lower_upper_letters_digits"`
  - Linha 225 (secção `[auth.email]`): `enable_confirmations = true`
  - Linhas 182–184: o valor `lower_upper_letters_digits` é um dos valores suportados pela doc do config (comentário nas linhas 182–183).
- **Rota alternativa analisada:** a política é aplicada pelo Supabase Auth (servidor), não pelo cliente — não há bypass no formulário. `enable_anonymous_sign_ins = false` (linha 177) e MFA desativado — coerente com a fase atual do produto.
- **Evidência:** linhas 181, 184, 225 de `config.toml`.
- **Risco residual (baixo):** `enable_signup = true` permanece aberto (registo público); depende do produto querer convites. Confirmação de email ativa reduz contas falsas.
- **Próxima ação:** sem ação imediata; considerar reavaliar `enable_signup` antes do lançamento.

---

## [DB-01/02] Hardening de subscriptions e audit_events (escrita só service_role)

- **Estado:** PASS
- **Criticidade:** Alta (auto-atribuição de plano / falsificação da trilha de auditoria)
- **Arquivos analisados:** `supabase/migrations/20260901000000_security_hardening.sql`, `supabase/migrations/20260107000000_remaining_entities.sql` (políticas originais)
- **Teste de reprodução (pré-correção):** `subscriptions_insert` e `subscriptions_update` (authenticated, `with check is_workspace_member`) permitiam a um membro inserir/alterar o próprio plano (`free/pro/concierge`) — auto-upgrade. `audit_events_insert` permitia forjar a trilha de auditoria.
- **Teste pós-correção (estático):**
  1. `drop policy if exists "subscriptions_insert"` e `"subscriptions_update"` em `public.subscriptions` (linhas 18–19) — os nomes batem exatamente com os criados em `20260107000000` (linhas 184–190). Confirmado.
  2. `drop policy if exists "audit_events_insert"` em `public.audit_events` (linha 25) — nome bate com o criado (linha 217). Confirmado.
  3. Após o drop, insert/update em ambas as tabelas sem política permissiva → negados por RLS para anon/authenticated; só service_role (bypassa RLS) escreve. SELECT de membros mantém-se (desejado).
  4. Sem política de delete/update em `audit_events` (nunca existiu) → já era negado; a trilha fica append-only.
- **Rota alternativa analisada:**
  - *Service role vazado ao cliente?* Não: a service_role vive só nos secrets do projeto/Vault; o cliente usa anon/JWT.
  - *Trigger/coluna default que contorne?* Não há triggers de escrita em subscriptions/audit_events no repositório.
- **Evidência:** linhas 18–25 da migração de hardening; políticas originais em `20260107000000_remaining_entities.sql` (linhas 180–219).
- **Risco residual (baixo):** se uma futura fase implementar billing, será preciso um caminho server-side explícito (Edge Function/service) para criar a subscription — o comentário na migração já o antecipa.
- **Próxima ação:** sem ação imediata; na Fase 5 (billing) criar o fluxo server-side dedicado.

---

## [DB-03] RPCs de Vault versionadas e restritas (get_vault_secret / vault_create_secret)

- **Estado:** PASS
- **Criticidade:** Alta (exfiltração de segredos se exequíveis por anon/authenticated)
- **Arquivos analisados:** `supabase/migrations/20260901000000_security_hardening.sql`, `supabase/functions/ai-gateway/index.ts`, `supabase/functions/linkedin-oauth-callback/index.ts`
- **Teste de reprodução (pré-correção):** funções de Vault sem versão explícita e/ou exequíveis por anon/authenticated permitiriam a um utilizador autenticado ler/gravar segredos via RPC.
- **Teste pós-correção (estático):**
  - `public.get_vault_secret(text)` (linhas 49–64) e `public.vault_create_secret(text,text)` (linhas 70–82): ambos `security definer`, `set search_path = public, vault`, corpo com referências qualificadas (`vault.decrypted_secrets`, `vault.create_secret`). Confirmado.
  - `revoke execute ... from anon, authenticated` + `revoke ... from public`; `grant execute ... to service_role` (linhas 66–68 e 84–86). Confirmado — só service_role executa.
  - Os clientes usam-nas apenas com service_role: `adminClient.rpc("get_vault_secret")` no ai-gateway (linhas 123, 133) e `supabase` (service_role) no linkedin-oauth-callback (linhas 47–52, 92–95). Confirmado.
- **Rota alternativa analisada:**
  - *Authenticated consegue executar?* Execute revogado de anon/authenticated/public → RPC negado. Sem bypass.
  - *Search path hijack?* `search_path` fixo a `public, vault` e referências schema-qualificadas → sem hijack.
  - *Vault não ativo?* Se a extensão/schema `vault` não existir no projeto alvo, a criação da função falha (referência a schema inexistente) — o Supabase cloud inclui o schema `vault` por omissão; local exige a extensão (disponível nos images recentes). A `[db.vault]` em config.toml está comentada — verificar antes do deploy.
- **Evidência:** linhas 49–86 da migração de hardening; uso em ambas as Edge Functions.
- **Risco residual (baixo):** depende do schema `vault` estar presente no projeto alvo; segredos em Vault continuam cifrados em repouso.
- **Próxima ação:** confirmar que o schema `vault` está ativo no projeto cloud antes do deploy das migrações (ou ativar `[db.vault]`/extensão localmente).

---

## [BA-01a/S-11] Removido fallback do service_role para a anon key no ai-gateway

- **Estado:** PASS
- **Criticidade:** Alta (degradação de privilégios / uso de anon onde se espera admin)
- **Arquivos analisados:** `supabase/functions/ai-gateway/index.ts`
- **Teste de reprodução (pré-correção):** `SUPABASE_SERVICE_ROLE_KEY ?? SUPABASE_ANON_KEY` fazia o `adminClient` degradar para anon quando a chave faltava — as RPCs de Vault falhariam silenciosamente ou, pior, operações "admin" correriam com a anon.
- **Teste pós-correção (estático):**
  1. Linha 26: `const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");` — sem fallback. Confirmado.
  2. Linhas 40–42: `adminClient` só criado se a chave existir (`? createClient(...) : null`). Confirmado.
  3. Linhas 120–122: se `!adminClient`, devolve 500 `"AI_PROVIDER_API_KEY não configurada no servidor"` — falha fechada (não degrada). Confirmado.
  4. `adminClient` apenas para vault RPCs (linhas 123, 133). Confirmado.
- **Rota alternativa analisada:** sem chave, o gateway continua a funcionar se `AI_PROVIDER_API_KEY` estiver em env (linha 118) — só o caminho Vault exige service_role; a falha é limpa e sem degradação.
- **Evidência:** linhas 26, 40–42, 120–128.
- **Risco residual (baixo):** se `AI_PROVIDER_API_KEY` e service_role estiverem ambos ausentes, o gateway devolve 500 até o operador configurar — comportamento intencional.
- **Próxima ação:** sem ação.

---

## [SB-04] CSP definido no Tauri (apps/desktop/src-tauri/tauri.conf.json)

- **Estado:** PASS
- **Criticidade:** Média (XSS/execução de conteúdo remoto na janela Tauri)
- **Arquivos analisados:** `apps/desktop/src-tauri/tauri.conf.json`
- **Teste de reprodução (pré-correção):** `"csp"` ausente (null) → a WebView podia carregar/executar scripts remotos e ligações arbitrárias.
- **Teste pós-correção (estático):**
  - Linha 22: `"csp": "default-src 'self'; connect-src 'self' https:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'"`. CSP presente (não null). Confirmado.
  - Restritividade: `default-src 'self'` (base restritiva); `script-src 'self'` bloqueia script inline/remoto (principal vetor XSS); `img-src`/`font-src` com `data:` (normal para assets Vite); `style-src 'unsafe-inline'` é uma pequena abertura (estilos inline — comum em React, não é vetor de execução). `connect-src 'self' https:` permite qualquer origem https — adequado a app com backend cloud, mas largo.
- **Rota alternativa analisada:** sem CSP anterior, um conteúdo injetado podia chamar `fetch` para qualquer host e executar script remoto; com a CSP atual, `script-src 'self'` impede o pior. Tauri valida/força a CSP na WebView.
- **Evidência:** linha 22 de `tauri.conf.json`.
- **Risco residual (baixo/médio):** `connect-src https:` (qualquer https) permite exfiltração para domínios arbitrários se houver XSS com script-src contornado; `style-src 'unsafe-inline'`. Para um app que só comunica com Supabase/LLM/LinkedIn, podia restringir a origens concretas.
- **Próxima ação (recomendada, não bloqueante):** restringir `connect-src` às origens efetivamente usadas (supabase.co, api.groq.com, api.openai.com, linkedin.com) e remover `'unsafe-inline'` de style-src se o CSS do Vite o permitir.

---

## [GOV-01] Documento de governação (docs/governance.md)

- **Estado:** PASS
- **Criticidade:** Baixa/Média (processo/organização, não runtime)
- **Arquivos analisados:** `docs/governance.md`
- **Teste de reprodução (pré-correção):** sem inventário de aplicação/processo de segurança → responsável, dados, planos de desativação indefinidos.
- **Teste pós-correção (estático):** documento criado com inventário em tabela (nome, tipo, repositório, proprietário, finalidade, dados processados, classificação, ambientes, URLs, dependências críticas, datas, contas de serviço) e secção "Processo de segurança" (reporte via SECURITY.md, CI, segredos, billing, desativação). Campos-chave presentes. Confirmado.
- **Rota alternativa analisada:** vários campos estão `DESCONHECIDO` (proprietário, próxima revisão, plano de desativação, contas organizacionais) — o próprio documento os sinaliza como "preencher antes do lançamento". É aceitável como fase inicial da governação.
- **Evidência:** linhas 6–24 (inventário) e 26–40 (processo) de `governance.md`.
- **Risco residual (baixo):** governação incompleta até os campos `DESCONHECIDO` serem preenchidos.
- **Próxima ação:** nomear o proprietário/responsável, agendar a revisão periódica, definir o plano de desativação e confirmar contas organizacionais antes do lançamento.

---

## [S-10] Scan de segredos em CI (gitleaks) e pre-commit (grep fallback)

- **Estado:** PASS
- **Criticidade:** Alta (chaves commitadas → exfiltração de credenciais)
- **Arquivos analisados:** `.github/workflows/ci.yml`, `.githooks/pre-commit`, `.env.example`
- **Teste de reprodução (pré-correção):** sem scan automático, uma chave (Groq `gsk_*`, LinkedIn `WPL_AP1.*`, service_role) commitada passava despercebida.
- **Teste pós-correção (estático):**
  1. CI (`.github/workflows/ci.yml`, linhas 16–25): job `secrets` corre `gitleaks/gitleaks-action@v2` com `fetch-depth: 0` (história completa) e `GITHUB_TOKEN`. Confirmado.
  2. Pre-commit (`.githooks/pre-commit`, linhas 10–22): se `gitleaks` disponível, corre `gitleaks detect --source . --staged`; senão, fallback `grep` sobre ficheiros staged com os padrões `gsk_[A-Za-z0-9]{20,}`, `WPL_AP1\.[A-Za-z0-9._=]+`, `SUPABASE_SERVICE_ROLE_KEY=[A-Za-z0-9._-]{20,}`; bloqueia o commit (`exit 1`) se detetar. Confirmado.
  3. O fallback grep está numa condição `if` → não aborta com `set -e` quando não há correspondências; `xargs -0 -r` lida com lista vazia. Sem falsos bloqueios.
  4. `.env.example` documenta variáveis mas sem valores reais (linhas 6–25); `.env`/credenciais estão no .gitignore (referido no pre-commit).
- **Rota alternativa analisada:**
  - *Fallback grep cobre tudo?* Não — só 3 padrões conhecidos (rede adicional); o scan autoritativo é o gitleaks da CI. Gitleaks no pre-commit só corre se instalado localmente; sem ele, o fallback é mais estreito. Risco residual aceite pelo desenho (CI como rede principal).
  - *CI só corre em push/PR para main/master — branches de trabalho fora?* O job `secrets` dispara em push (todos os branches, `on: push`) e pull_request; a ação gitleaks com `fetch-depth: 0` cobre a história. Adequado.
- **Evidência:** `.github/workflows/ci.yml` linhas 13–25; `.githooks/pre-commit` linhas 10–22; `.env.example`.
- **Risco residual (baixo):** a cobertura grep local é estreita; confia-se no gitleaks da CI para padrões gerais.
- **Próxima ação (recomendada):** instalar gitleaks nos ambientes dev (para o pre-commit usar a deteção completa); considerar um job de revogação/rotação imediata documentado no `SECURITY.md` quando o gitleaks acusa.

---

## Resumo executivo

| ID | Estado | Criticidade | Nota |
|---|---|---|---|
| IA-08 | **PASS** | Alta | userClient com JWT em todas as operações RLS; admin só no Vault + quota; erros genéricos. Residual de quota corrigido (adminClient). |
| AA-02 | **PASS** | Média | Demo exige `VITE_DEMO_MODE === "true"`; E2E força o flag; testes cobrem os cenários. Gate é client-side (RLS é a segurança real). |
| AA-01/04 | **PASS** | Média | min 8, lower+upper+digits, enable_confirmations=true. |
| DB-01/02 | **PASS** | Alta | Drops corretos (nomes batem); escrita só service_role. |
| DB-03 | **PASS** | Alta | RPCs security definer, search_path fixo, execute só service_role. |
| BA-01a/S-11 | **PASS** | Alta | Fallback anon removido; falha fechada. |
| SB-04 | **PASS** | Média | CSP presente e razoavelmente restritiva; `connect-src https:` e `style-src unsafe-inline` podem ser afinados. |
| GOV-01 | **PASS** | Baixa/Média | Documento criado com inventário; campos DESCONHECIDO por preencher. |
| S-10 | **PASS** | Alta | gitleaks na CI + fallback grep no pre-commit. |

**Limitações da verificação:** verificação estática (leitura + análise de caminhos alternativos + testes já existentes no repo). Não foram executados `supabase test db`, `pnpm test` nem Playwright neste ambiente; recomenda-se correr a suíte no CI para fechar a evidência dinâmica.

**Ações prioritárias recomendadas (residuais):**
1. [IA-08] ✔ CORRIGIDO — aplicação de quota via `adminClient` (service_role); alternativa futura: RPC `security definer` dedicada.
2. [AA-02] Guardrail no build de produção que bloqueie demo sem cloud.
3. [DB-03] Confirmar schema `vault` ativo no projeto cloud antes do deploy.
4. [SB-04] Afinar `connect-src`/`style-src` (não bloqueante).
5. [GOV-01] Preencher campos `DESCONHECIDO` antes do lançamento.
6. Commitar as correcções num PR com revisão (atualmente no working tree, não commitadas).
