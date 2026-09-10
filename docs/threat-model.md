# Modelo de ameaças — Ghost Profile LinkedIn

**Fase 4 — Integrações** · Documento vivo, revisto a cada fase.

## 1. Avaliar as respostas às seguintes perguntas

### O que estamos a construir?
Um motor de ghostwriting para LinkedIn: analisa o perfil do utilizador,
compreende objetivos e desenvolve presença no LinkedIn — auditoria, calendário
editorial, geração de conteúdo com gate de validação e gestão de contactos.

### O que pode correr mal?
1. **Vazamento de dados entre contas** — um utilizador vê histórias, rascunhos
   ou keywords de outro (violação do critério de aceitação do MVP).
2. **Conteúdo "pronto" que falhou o gate** chega ao utilizador (quebra RF-03).
3. **Publicação não autorizada** no LinkedIn (quebra RF-05).
4. **Endpoint de IA sem autenticação/quota** a queimar tokens (achado real do
   projeto Organiza).
5. **Dados sensíveis em repouso** (histórias, rascunhos) sem cifra.
6. **Chaves de IA expostas** no cliente.

### O que damos valor (ativos)?
- Dados do utilizador: histórias, rascunhos, keywords, contactos, voz.
- Integridade do gate (nenhum conteúdo passa como pronto sem validação).
- Autorização explícita da publicação.
- Quota e custos de IA controldos.

### Quem pode querer atacar-nos?
- Utilizadores maliciosos de outra conta (burlar isolamento).
- Atacante externo à procura de endpoint de IA não autenticado (burn tokens).
- Pessoa com acesso físico ao dispositivo (ler cache local não cifrada).

### Que capacidades queremos garantir? (CIA)
- **Confidencialidade:** dados isolados por conta; cache cifrada.
- **Integridade:** gate de validação não contornável; ninguém marca "ready" sem
  resultado aprovado.
- **Disponibilidade:** abertura inicial < 3s; quotas de IA para evitar abuso.

## 2. Definição dos níveis de risco

| Nível | Significado |
|---|---|
| **Crítico** | Impacto legal/reputacional grave; vazamento de dados entre contas. |
| **Alto** | Quebra de integridade do conteúdo ou publicação não autorizada. |
| **Médio** | Abuso de quota de IA, acesso não autorizado sem vazamento direto. |
| **Baixo** | Inconveniente, sem impacto material. |

## 3. Decisões tomadas nesta fase (mitigações)

| # | Ameaça | Risco | Mitigação (implementada nesta fase) |
|---|---|---|---|
| T-01 | Vazamento entre contas | **Crítico** | RLS em todas as tabelas com `workspace_id`; teste positivo e negativo (pgTAP `rls.test.sql`); helper `is_workspace_member` `security definer`. |
| T-02 | ContentItem "ready" sem gate | **Alto** | Invariante `content_gate_guard` ao nível da BD (trigger); schema Zod com superRefine; testes. |
| T-03 | Publicação não autorizada | **Alto** | Não existe publicar automático nesta fase; requer confirmação explícita (RF-05). Integração LinkedIn só na Fase 4 com aprovação. |
| T-04 | Endpoint IA sem auth/quota | **Alto** | Exigência do PLR secção 4: nenhum endpoint de IA sem autenticação e quota; `AiRun` persiste tokens por conta; quota na `workspaces`. |
| T-05 | Sensíveis em repouso | **Médio** | ⚠ **Reavaliado a 2026-09-10 (decisão D-01, cloud-first):** não há cache local cifrado — `@ghost/local-store` nunca foi dependência da app e **deixa de estar nos planos**. O "repouso" dos dados sensíveis é o Postgres do Supabase (cifrado pela plataforma) + `localStorage` **em claro** para sessão/workspace (`appState.ts:56,67,86,101`). Mitigação real: RLS + chaves de IA só server-side. Registo em `docs/issue-tracker.md` (`SYNC-03`, eixo Segurança 4.6). |
| T-06 | Idempotência só em memória | **Médio** | Guardas (ex.: "história já sugerida hoje") persistidas em BD (`story_suggestions` com chave única). ⚠ O índice de `ai_runs.idempotency_key` **não é único** (`20260107000000:108-109`) → ver `AI-02`. |
| T-07 | Scraping/automação de browser | **Médio** | ADR-004: só API autorizada. Sem scraping. |

- **`MemoryStore` (browser dev/E2E)**: em memória, sem persistência — não guarda
  dados entre sessões, pelo que não há dados sensíveis em repouso no browser.
  ⚠ **Correcção 2026-09-10:** a frase anterior a esta prometia que "a persistência real é
  SQLite cifrado no lado Rust/Tauri (Fase 2/3)". **Isso não existe nem vai existir**: o
  renderer não importa `@tauri-apps/api` e a decisão D-01 (`docs/issue-tracker.md`) é
  **cloud-first** — a persistência passa a ser o Supabase, lido e escrito pelas páginas.
  O `@ghost/local-store` fica como biblioteca não usada até haver caso de offline.

## 4. Novos riscos introduzidos pela arquitetura

- **Função `security definer`**: `is_workspace_member` é `security definer` para
  ler membros sob RLS. Risco de abuso se `search_path` não for fixo — fixado para
  `public`. Revisar a cada função nova.
- **Trigger `content_gate_guard`**: é `security definer` e executa como dono da
  tabela. Confirmar que não permite elevar privilégios (só faz `select` em
  `content_gate_results`).
- **`MemoryStore` (browser dev/E2E)**: em memória, sem persistência — não guarda
  dados entre sessões, pelo que não há dados sensíveis em repouso no browser. A
  persistência real é SQLite cifrado no lado Rust/Tauri (Fase 2/3) usando o
  schema do `@ghost/local-store`; o contrato `AppStore` é o mesmo.
- **Gerador offline determinístico (Fase 1)**: sem chamadas de IA — nenhum token
  consumido e nenhum endpoint de IA exposto (T-04 não aplicável nesta fase).
- **Sync outbox → Supabase (Fase 2)**: o `SyncEngine` envia upserts com
  `onConflict: "id"` — idempotente na cloud, nunca duplica por chave. O
  `SupabaseGateway` usa a chave anon (pública); a autenticação é feita por
  sessão (RF-01). Os payloads do outbox local são cifrados em repouso antes de
  saírem do dispositivo.
- **Auth demo (Fase 2)**: sem Supabase configurado, a UI corre com sessão local
  (demo) — nenhum dado sai do dispositivo. Com `VITE_SUPABASE_URL`, a mesma
  interface passa a usar Supabase Auth real (RF-01 mantido em ambos os modos).
- **Ai-gateway (Fase 3)**: nenhum endpoint de IA sem autenticação e quota — o
  `AiGateway` verifica quota ANTES do primeiro token; a Edge Function exige
  Bearer JWT válido (RF-01) e membro do workspace (403). A chave do provedor
  (`AI_PROVIDER_API_KEY`) vive SÓ em secret server-side — nunca no bundle do
  cliente. Cada execução regista um `AiRun` com tokens e idempotência por
  `idempotency_key` persistida.
- **LinkedIn OAuth (Fase 4)**: só API autorizada, sem scraping (ADR-004). O
  fluxo usa PKCE + `state` persistido em `integration_connections` (proteção
  CSRF); a troca do código por token acontece server-side (Edge Function com
  client secret) e o token é guardado **cifrado no Supabase Vault** — o cliente
  só vê o `token_ref`, nunca o token em claro.
- **Publicação LinkedIn (Fase 4)**: `createPost` **exige `confirmed: true`**
  (RF-05) — sem confirmação explícita a publicação é bloqueada no código e
  testada.
- **`maturity_snapshots` + `self_reported_ssi` (Escala Ghost, Fase 7)**:
  o SSI é dado autorreportado do utilizador sobre si próprio — mesmo
  isolamento por `workspace_id` (RLS positivo/negativo testado), nunca exposto
  em endpoint público. A coluna tem check `between 0 and 100`. A
  `maturity_version` é persistida por snapshot para auditoria histórica.
- **`post_engagements` (v0.3, input manual de engagement)**: interações
  observadas pelo utilizador nos seus próprios posts — mesmo isolamento por
  `workspace_id` (RLS positivo/negativo testado). Contadores validados `>= 0`
  no domínio e na BD. Não há analytics API externa (ADR-004): é um registo
  autorreportado, sem endpoint público.

## 5. Checklist de segurança (a rever antes de fechar cada tarefa — PLR secção 4)

- [ ] ⚠ Nenhum endpoint de IA sem autenticação e quota **verificados em execução** — o
  enquadramento existe (AiGateway + Edge Function com JWT e quota antes do token), mas a
  função nunca foi deployada nem testada contra Postgres (`SEC-02`), a quota é **escrita pelo
  próprio cliente** (`QUOTA-01`) e `operation` não é validada contra o enum (`AI-01`).
- [ ] Toda a guarda de idempotência persiste em BD e é **única**: a chave está persistida,
  mas o índice de `ai_runs.idempotency_key` não é único (`AI-02`); e o `onConflict: "id"` do
  sync que aqui se apontava como prova de idempotência é exatamente o vetor do `QUOTA-01`.
- [ ] Cifra em repouso no SQLite local — **não implementado e fora dos planos** (decisão
  D-01, cloud-first): `@ghost/local-store` não é dependência da app. Este ponto estava
  marcado como concluído até 2026-09-10; a caixa estava mal assinalada.
- [x] Sem scraping/automação de browser no LinkedIn (só API autorizada — ADR-004;
  OAuth com PKCE e state persistido).
- [x] Chaves de IA e de integração só server-side (secret `AI_PROVIDER_API_KEY`;
  `LINKEDIN_CLIENT_SECRET` na Edge Function; token LinkedIn no Supabase Vault).
- [x] Toda tabela nova tem RLS com teste positivo E negativo.
- [x] Nenhum ContentItem "ready" sem ContentGateResult aprovado (gate local no
  `ContentRepository` do local-store + trigger na BD).
- [x] `search_path` fixo em toda função `security definer`.
- [x] `self_reported_ssi` (Escala Ghost) isolado por `workspace_id` e sem
  exposição pública — dado autorreportado do utilizador (migration + teste
  RLS positivo/negativo).
- [x] `post_engagements` (v0.3) isolado por `workspace_id` com RLS
  positivo/negativo e contadores `>= 0` (domínio + BD) — engagement
  autorreportado, sem analytics externa (ADR-004).
