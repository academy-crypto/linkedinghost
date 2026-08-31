# Auditoria de Segredos e Exposição — Ghost Profile LinkedIn

**Data:** 2026-09 (sessão corrente)
**Escopo:** stack Tauri desktop + React/Vite + Supabase (Edge Functions, Vault, RLS, Auth)
**Modo:** leitura apenas — nenhum ficheiro foi alterado; nenhuma credencial foi usada.

Este relatório cobre a **gestão de segredos** (chaves de API, client secrets OAuth,
chaves de serviço Supabase, tokens armazenados) e a **exposição** de material
sensível no repositório, no bundle compilado, no histórico git, em docs e em
ficheiros de credenciais em texto claro.

> **Regra aplicada:** nenhum valor de segredo é revelado. Todos são mascarados
> (ex.: `gsk_4NY5***`). A classificação distingue o que é *público por design*
> (chave anon) do que é *vazamento real*.

---

## Resumo executivo

| ID | Severidade | Item | Estado |
|----|-----------|------|--------|
| S-01 | **CRÍTICO** | Chave real do Groq (`gsk_4NY5***`) em texto claro no root | Ativa, não commitada, mas em disco (plaintext) |
| S-02 | **ALTO** | Client Secret real do LinkedIn (`WPL_AP1.9hAJ***`) em texto claro no root | Ativa, não commitada, mas em disco (plaintext) |
| S-03 | BAIXO | `apikey.txt` com chave truncada ("g") | Truncada (não é segredo real) |
| S-04 | INFO (by design) | `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY` | Públicas por design (esperado no bundle) |
| S-05 | INFO (OK) | `SUPABASE_SERVICE_ROLE_KEY` | Só server-side (Edge Functions), nunca no bundle |
| S-06 | INFO (OK) | Token LinkedIn em `integration_connections.token_ref` | Guardado no Supabase Vault (cifrado); cliente só vê o ref |
| S-07 | INFO (OK) | Histórico git | Sem segredos commitados |
| S-08 | INFO (OK) | Bundle compilado | Sem chave privada (só credenciais públicas Supabase) |
| S-09 | BAIXO | RPCs `get_vault_secret`/`vault_create_secret` não versionadas em migrations | Lacuna de versionamento / verificabilidade |
| S-10 | BAIXO | Sem scan de segredos em pre-commit/CI | Melhoria recomendada |
| S-11 | BAIXO | Fallback service_role→anon no `ai-gateway` | Nota, aceitável |

**Ação imediata recomendada:** revogar/rodar **S-01** e **S-02** (chaves reais em
texto claro em disco) e não os voltar a colocar no repositório.

---

## Detalhe dos achados

### S-01 — CRÍTICO: Chave real do Groq em texto claro

- **Tipo:** privada (LLM provider key — acesso pago à API Groq).
- **Localização:** `apikey copy.txt` (raiz do repositório).
- **Snippet mascarado:** `Authorization: Bearer gsk_4NY5***`
- **Cobertura gitignore:** ✓ coberto por `*apikey*.txt` (linha 27 do `.gitignore`).
- **Estado git:** não rastreado (`git ls-files` sem resultados; `git check-ignore` confirma).
- **Impacto:** a chave é **real e ativa**. Está em texto claro em disco na raiz do
  projeto. Não foi commitada, mas pode ser apanhada por backups (o `.7z`
  `ghost-profile-linkedin_v1.7z` referido no `.gitignore` contém os segredos),
  pela extração de sessão (`.dsh-session-extract/`) ou por qualquer ferramenta de
  indexação local. Um atacante com acesso ao ficheiro pode gastar tokens Groq
  (custo financeiro) e usar o modelo sob a conta da vítima.
- **Recomendação:** **REVOGAR e ROTACIONAR imediatamente** no painel Groq
  (console.groq.com → API Keys → revoke `gsk_4NY5***`). Regenerar e armazenar
  apenas como secret do projeto Supabase (`supabase secrets set AI_PROVIDER_API_KEY`)
  ou no Vault — nunca em texto claro no repo.

### S-02 — ALTO: Client Secret real do LinkedIn em texto claro

- **Tipo:** privada (OAuth client secret — permite trocar códigos por tokens e
  usá-los em nome da app LinkedIn).
- **Localização:** `Application credentials_linkedin.txt` (raiz do repositório).
- **Snippet mascarado:** `Client ID: 77km***` · `Primary Client Secret: WPL_AP1.9hAJ***`
- **Cobertura gitignore:** ✓ coberto por `*credentials*.txt` (linha 26 do `.gitignore`)
  e pelo nome explícito (linha 25).
- **Estado git:** não rastreado (confirmado).
- **Impacto:** client secret **real e ativo** em texto claro em disco. Com ele um
  atacante pode completar o fluxo OAuth da app (autorização em nome da app),
  dentro do redirecionamento configurado. Não foi commitado, mas a exposição em
  disco (backup `.7z`, extract de sessão) é real.
- **Recomendação:** **REVOGAR e ROTACIONAR** no LinkedIn Developer Portal
  (app → Auth → regenerar client secret). A partir daí usar apenas
  `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` como secrets do projeto Supabase
  ou no Vault (a Edge Function `linkedin-oauth-callback` já os lê de lá).

### S-03 — BAIXO: `apikey.txt` com chave truncada

- **Tipo:** não é um segredo válido (apenas o caractere `g`).
- **Localização:** `apikey.txt` (raiz).
- **Snippet mascarado:** `Authorization: Bearer g`
- **Cobertura gitignore:** ✓ coberto por `*apikey*.txt`.
- **Impacto:** nenhum (valor inutilizável). Indica que o ficheiro foi editado
  para remover a chave. Recomenda-se apagá-lo para evitar confusão.

### S-04 — INFO (por design): Credenciais públicas Supabase no `.env` e no bundle

- **Tipo:** pública projetada para navegador (Supabase anon/publishable).
- **Localização:** `.env` (raiz, gitignored) e inline no bundle compilado
  `apps/desktop/dist/assets/index-*.js`.
- **Valores verificados (esperados):**
  - `VITE_SUPABASE_URL=https://grpx***.supabase.co`
  - `VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIs***` (JWT role `anon`)
  - `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_***`
- **Análise:** estes valores **têm de** estar no bundle do cliente por design
  do Supabase (o `supabase-js` no `authService.ts`/`syncService.ts` usa
  `import.meta.env.VITE_*`). **NÃO é um achado de vazamento por si só.**
  É achado apenas se a anon key tiver privilégios extra via RLS mal configurada
  — **fora do escopo deste relatório** (auditada em separado, ver
  `docs/threat-model.md` e testes RLS). `.env` está gitignored (linha 17) e não
  rastreado.
- **Recomendação:** nenhuma rotação necessária (são públicas por design). Garantir
  que a RLS restringe `anon` (fora deste escopo).

### S-05 — INFO (OK): `SUPABASE_SERVICE_ROLE_KEY` só server-side

- **Tipo:** admin (acesso total à BD).
- **Localização:** apenas em Edge Functions:
  - `supabase/functions/ai-gateway/index.ts` → `Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")`
  - `supabase/functions/linkedin-oauth-callback/index.ts` → `Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")`
- **Bundle:** não contém `service_role` (verificado: `contains service_role: False`).
- **Repositório/docs:** apenas referido por nome (nunca com valor) em
  `docs/supabase-setup.md` (linha 109: "só para tooling local, nunca no bundle") e
  `docs/progress-log.md`. Não está no `.env`.
- **Impacto:** correto — a chave de serviço nunca é exposta ao cliente.

### S-06 — INFO (OK): Token LinkedIn cifrado no Supabase Vault

- **Tipo:** sessão/temporária (access token OAuth).
- **Localização:** `supabase/functions/linkedin-oauth-callback/index.ts`.
- **Análise do fluxo (verificado):**
  1. O `state` (CSRF) é validado contra `integration_connections.oauth_state`.
  2. A troca de código por token acontece **server-side** com o client secret.
  3. O access token é guardado via `rpc("vault_create_secret", { name: 'linkedin_token_<workspace>' })`
     → **Supabase Vault (cifrado)**; só o `secretId` vai para `integration_connections.token_ref`.
  4. O cliente nunca recebe o token em claro; `publishService.ts` recebe o token
     injetado server-side, **nunca de VITE_** (comentário explícito no código).
- **RLS:** a policy `integration_connections_select` restringe por
  `is_workspace_member(workspace_id)` — `token_ref` (id do segredo no Vault, não
  o token) só é visível a membros do próprio workspace.
- **Impacto:** conforme a boa prática (ADR / PLR §4). O valor real não está em
  claro em BD nem no bundle.

### S-07 — INFO (OK): Histórico git sem segredos

- **Verificação:** `git log -S 'gsk_'` → a única ocorrência é a string de código
  `apiKey.startsWith("gsk_")` na Edge Function (d677095), **não** uma chave real.
  `git log -S 'WPL_AP1'` → zero ocorrências. Nenhum `.env`, `apikey*`, `*credentials*`
  está em `git ls-files`.
- **Impacto:** o histórico está limpo — sem revogação por motivo de commit.

### S-08 — INFO (OK): Bundle compilado sem chave privada

- **Localização:** `apps/desktop/dist/assets/index-Ck4LhpWL.js`.
- **Verificado:** contém o project ref Supabase, a anon key e a publishable key
  (esperado — S-04). **NÃO contém**: `gsk_`, `WPL_AP1`, `service_role`,
  `api.groq.com`, `AI_PROVIDER_API_KEY`. O `OpenAICompatibleProvider` está no
  bundle como código (construtor recebe chave por injeção), mas sem valor embutido.
- **Impacto:** nenhum vazamento de chave privada no bundle. O fluxo de IA real é
  sempre pela Edge Function (server-side).

### S-09 — BAIXO: RPCs do Vault não versionadas em migrations

- **Tipo:** webhook/função (infra).
- **Localização:** chamadas a `rpc("get_vault_secret", ...)` e
  `rpc("vault_create_secret", ...)` em ambas as Edge Functions; **não existe
  definição destas funções em `supabase/migrations/*.sql`** (grep sem resultados).
- **Impacto:** a infra funciona (Supabase Vault expõe as funções na schema
  `vault`), mas os wrappers `public.*` invocados não estão versionados no repo —
  não é possível verificar a partir do repo que estão `security definer` e
  restritas a `service_role`. É uma lacuna de *reprodutibilidade/auditabilidade*,
  não uma exposição comprovada.
- **Recomendação:** criar uma migration que defina `get_vault_secret`/
  `vault_create_secret` como `security definer` e revogar `execute` para
  `anon`/`authenticated` (apenas `service_role`), para garantir que clientes não
  as podem chamar.

### S-10 — BAIXO: Sem scan de segredos em pre-commit/CI

- **Tipo:** processo.
- **Localização:** `.githooks/pre-commit` (só typecheck+lint+test),
  `.github/workflows/ci.yml` (só typecheck/lint/test/build/e2e/pgTAP/tauri;
  usa apenas `GITHUB_TOKEN` auto-injetado, sem secrets de projeto).
- **Impacto:** a CI **não requer nem vaza secrets** (OK), mas também não há
  guarda automática contra novos ficheiros de credenciais (gitleaks/trufflehog).
- **Recomendação:** adicionar um passo de scan de segredos (ex.: gitleaks) ao
  pre-commit e à CI.

### S-11 — BAIXO: Fallback service_role→anon no ai-gateway

- **Tipo:** código (robustez).
- **Localização:** `supabase/functions/ai-gateway/index.ts` linha 16:
  `Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? SUPABASE_ANON_KEY`.
- **Impacto:** se a service role key não estiver definida no deploy, o client
  admin degrada para anon. Como a função ainda exige JWT + quota + membro, o
  impacto prático é limitado, mas é preferível falhar (erro 500) a degradar.
- **Recomendação:** remover o fallback e exigir `SUPABASE_SERVICE_ROLE_KEY` no
  deploy.

---

## Itens verificados sem problemas (não-achados)

| Item | Resultado |
|------|-----------|
| `.gitignore` cobre `.env`, `apikey.txt`, `apikey copy.txt`, `Application credentials_linkedin.txt`, `mcp supbase.txt`, `.7z`, `.dsh-session-extract/` | ✓ confirmado com `git check-ignore` |
| `mcp supbase.txt` | Apenas URL do MCP Supabase — sem credenciais |
| `providers.ts` (`providerFromEnv`) | Lê `process.env.AI_PROVIDER_API_KEY` com guarda para browser; só contexto server/test. Cliente (`generateAi.ts`) usa `MockProvider` por omissão — nunca lê a chave |
| `authService.ts` / `syncService.ts` | Só `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (públicas) via `import.meta.env` |
| `publishService.ts` | Token LinkedIn injetado server-side; nunca `VITE_*` |
| `docs/supabase-setup.md`, `docs/progress-log.md`, `docs/threat-model.md` | Só nomes de env vars e orientação — sem valores reais commitados |
| `supabase/config.toml` (linha 100: `openai_api_key = "env(OPENAI_API_KEY)"`) | Lê de env var (Studio local), sem valor hardcoded |
| CI (`ci.yml`) | Não requer `.env` nem secrets reais; `GITHUB_TOKEN` é auto-injetado e escopado |
| Githooks | `pre-push` bloqueia force push; `pre-commit` corre verificações (sem scan de segredos — ver S-10) |

---

## Classificação por tipo (taxonomia pedida)

- **pública projetada para navegador:** S-04 (URL + anon + publishable Supabase).
- **privada:** S-01 (Groq), S-02 (LinkedIn secret).
- **admin:** S-05 (service role — OK, server-side), S-09 (RPCs Vault).
- **sessão/temporária:** S-06 (token OAuth LinkedIn no Vault — OK).
- **webhook/função:** S-09, S-11.
- **sem classificação (lixo/truncada):** S-03.

---

## Recomendações finais (por prioridade)

1. **REVOGAR e ROTACIONAR (urgente)** a chave Groq `gsk_4NY5***` (S-01) no console
   Groq. A chave é real e está em texto claro em disco.
2. **REVOGAR e ROTACIONAR (urgente)** o client secret LinkedIn `WPL_AP1.9hAJ***`
   (S-02) no LinkedIn Developer Portal.
3. **Apagar** `apikey copy.txt`, `apikey.txt`, `Application credentials_linkedin.txt`
   da raiz após a rotação, e destruir/guardar com segurança o backup
   `ghost-profile-linkedin_v1.7z` (contém os segredos).
4. **Versionar** os wrappers RPC `get_vault_secret`/`vault_create_secret` numa
   migration com `security definer` + revogação de `execute` para
   `anon`/`authenticated` (S-09).
5. **Adicionar scan de segredos** (gitleaks) ao pre-commit e à CI (S-10).
6. **Remover o fallback** service_role→anon no `ai-gateway` (S-11).
7. Manter a regra: `AI_PROVIDER_API_KEY`, `LINKEDIN_CLIENT_ID/SECRET` e
   `SUPABASE_SERVICE_ROLE_KEY` apenas como secrets do projeto Supabase / Vault —
   nunca em `.env` versionado, docs ou disco em claro.

---

*Relatório gerado pelo Superagente 3 — Auditor de segredos e exposição (modo leitura).*
