# Sandbox Audit — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01

## 1. Escopo

Este produto **não tem** uma funcionalidade de execução de código gerado por
utilizadores finais. O escopo real deste superagente é o ambiente de
desenvolvimento onde os loops de implementação/auditoria rodam — o mesmo
ambiente do agente de codificação (Target (b) em ai-agent-risk.md).

## 2. Ambiente de desenvolvimento

### SB-01 · INFORMAÇÃO — Código gerado por IA (correções) executado localmente

- **Estado:** Reproduzida com segurança (observação).
- **Arquivo:** comandos `pwsh` executados neste loop.
- **Descrição:** o código modificado por este agente (correções de segurança)
  é executado localmente via `pnpm typecheck`, `pnpm test`, `pnpm build`.
  Isto é o funcionamento normal de desenvolvimento.
- **Acesso ao sistema de ficheiros:** limitado ao workspace (política
  `workspace-write` do DSH); fora do workspace é negado. Confirmado:
  tentativas de ler ficheiros do sistema (`C:\Windows\system32`) falham.
- **Acesso à rede:** `pwsh` tem acesso à rede (git fetch, npm install, etc.)
  mas o Supabase real não tem credenciais de escrita no ambiente.
- **Acesso a variáveis de ambiente:** `Get-ChildItem Env:` mostra vars do
  processo DSH (incluindo `DSH_*`). O `.env` do projeto tem apenas anon key
  (pública) e API key truncada (sem valor). `SUPABASE_SERVICE_ROLE_KEY` **não**
  está presente — boa prática.
- **Privilégios:** processo `node.exe` (usuário normal, não admin).
- **Veredito:** sem segredos de produção no ambiente; rede acessível mas sem
  credenciais de produção.

### SB-02 · INFORMAÇÃO — Separação `.env` de desenvolvimento vs produção

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `.env` na raiz, `supabase/config.toml`.
- **Descrição:** o `.env` atual contém `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`
  (públicas) e `AI_PROVIDER_API_KEY=g` (truncada, sem valor). **Não há uma
  separação formal entre `.env.dev` e `.env.prod`**. O `.gitignore` tem
  `.env.*` e `!.env.example` — uma `.env.example` não existe (recomendado).
- **Impacto:** o `.env` único serve para dev e (se usado em build) para
  produção. Os valores atuais (anon key, publishable key) são públicos; se no
  futuro houver chaves privadas, a separação será necessária.
- **Correção recomendada:** criar `.env.example` com placeholders e adicionar
  `.env.prod` ao `.gitignore` (já coberto por `.env.*`). Documentar o processo
  de setup de env.

### SB-03 · INFORMAÇÃO — Migrações não correm automaticamente para produção

- **Estado:** Reproduzida com segurança.
- **Arquivo:** `.github/workflows/ci.yml`, `supabase/migrations/*`.
- **Descrição:** as migrações são aplicadas manualmente (via MCP do Supabase ou
  `supabase db push`). Não há script automático que aplique migrações a
  produção sem aprovação humana. O CI corre `supabase start` (local Docker),
  não `supabase db push`.
- **Veredito:** OK.

### SB-04 · INFORMAÇÃO — Tauri CSP null

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `apps/desktop/src-tauri/tauri.conf.json` linha 22: `"csp": null`.
- **Descrição:** a Tauri WebView não tem Content-Security-Policy. Para uma app
  que carrega conteúdo local (frontendDist), o risco é baixo, mas seria boa
  prática adicionar uma CSP base (ex.: `default-src 'self'`).
- **Correção recomendada:** adicionar CSP em `tauri.conf.json`:
  `"csp": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'"`
- **Risco residual:** Baixo (app local, sem conteúdo remoto).

### SB-05 · INFORMAÇÃO — Sem timeout/limite de execução em scripts de build/teste

- **Estado:** Reproduzida com segurança (código).
- **Arquivo:** `package.json` scripts.
- **Descrição:** os scripts `test`, `build`, `typecheck` não têm timeout
  explícito. O Vite/vitest têm timeouts padrão razoáveis. Aceitável para
  desenvolvimento local.

## 3. Isolamento de ambientes (dev vs prod)

| Aspeto | Dev | Produção |
|---|---|---|
| Supabase local | Docker (não disponível) | Projeto cloud `grpxjyubijnueirmoinp` |
| Supabase cloud | Anon key (pública) | Anon key + service_role (não no repo) |
| `.env` | Único (raiz) | Deve ser outro `.env.prod` |
| Migrações | `supabase start` (CI) | `supabase db push` manual |
| Chaves LLM | Truncada/placeholder | Vault ou secrets do projeto |
| Tauri build | Vite dev | Vite build + Tauri build |

**Veredito:** separação parcial. O `.env` único é o ponto fraco principal —
se contiver chaves de produção no futuro, o risco aumenta. Para já, os valores
no `.env` são públicos (anon key) ou truncados (AI_PROVIDER_API_KEY=g).

## 4. Summary

| ID | Severidade | Título | Estado |
|---|---|---|---|
| SB-01 | Informativa | Código gerado executado localmente (desenvolvimento normal) | OK |
| SB-02 | Informativa | Sem `.env` separado dev/prod + sem `.env.example` | A corrigir |
| SB-03 | — | Migrações não automáticas para produção | OK |
| SB-04 | Baixa | Tauri CSP null | A corrigir |
| SB-05 | — | Sem timeout de execução (aceitável) | OK |

**Conclusão:** o ambiente de desenvolvimento tem controlos básicos de sandbox.
Sem achados críticos ou altos. Recomendações: criar `.env.example`, adicionar
CSP ao Tauri.