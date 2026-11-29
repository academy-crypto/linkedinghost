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
| T-05 | Sensíveis em repouso | **Médio** | SQLite local com cifra em repouso (Fase 1); chaves de IA só server-side. |
| T-06 | Idempotência só em memória | **Médio** | Guardas (ex.: "história já sugerida hoje") persistidas em BD (`story_suggestions` com chave única). |
| T-07 | Scraping/automação de browser | **Médio** | ADR-004: só API autorizada. Sem scraping. |

## 4. Novos riscos introduzidos pela arquitetura

- **Função `security definer`**: `is_workspace_member` é `security definer` para
  ler membros sob RLS. Risco de abuso se `search_path` não for fixo — fixado para
  `public`. Revisar a cada função nova.
- **Trigger `content_gate_guard`**: é `security definer` e executa como dono da
  tabela. Confirmar que não permite elevar privilégios (só faz `select` em
  `content_gate_results`).
- **`MemoryStore` e persistência local no browser — fechado `LEAK-01` (2026-09-25)**:
  - **Outbox (`OUTBOX-01` / `secureOutboxStorage.ts`)**: o journal de outbox deixou de ser
    gravado em `localStorage` (`ghost.outbox.v1:<uid>`). Passou a viver exclusivamente em
    `sessionStorage` (`ghost.outbox.v2:<uid>`) com envelope JSON e **TTL de 30 minutos**
    (`OUTBOX_JOURNAL_TTL_MS`), preservando sobrevivência a F5 na mesma aba e isolamento
    por dono (`bindUser`). As chaves legadas `ghost.outbox.v1:<uid>` em `localStorage`
    são removidas proativamente na leitura (`readOutboxJournal`) e no logout
    (`purgeOnLogout` / `purgeOutboxJournal`), garantindo **zero escrita** de payloads de
    conteúdo ou histórias em `localStorage`.
  - **Workspace (`workspaceStorage.ts`)**: o objeto guardado em `localStorage`
    (`ghost.workspace`) é sanitizado antes de persistir (`sanitizeWorkspaceForStorage`),
    omitindo `profile` (nicho, público prioritário, frases banidas, vocabulário e
    evidências) e detalhes sensíveis de `voice`, mantendo apenas metadados operacionais
    mínimos (`id`, `name`, `persona`, `ownerId`, `createdAt`, `updatedAt`,
    `aiQuotaMonthlyTokens`, `aiQuotaUsedTokens`). A migração da chave legada
    `ghost_current_workspace` também grava já sanitizada.
- **Gerador offline determinístico (Fase 1)**: sem chamadas de IA — nenhum token
  consumido e nenhum endpoint de IA exposto (T-04 não aplicável nesta fase).
- **Sync outbox → Supabase (Fase 2)**: o `SyncEngine` envia upserts com
  `onConflict: "id"` — idempotente na cloud, nunca duplica por chave. O
  `SupabaseGateway` usa a chave anon (pública); a autenticação é feita por
  sessão (RF-01). Com o encerramento de `LEAK-01`, o journal local é estritamente
  transitório por aba (`sessionStorage`, TTL 30 min) e purgado no logout; o transporte
  até ao Postgres é HTTPS e o repouso na cloud segue RLS/at-rest do projeto.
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
- **Open Permissions (sem aprovação Partner)**: o app opera no tier self-serve
  do LinkedIn Developer Portal. Limites explícitos deste tier: sem publicação em
  página de empresa, sem leitura do feed do utilizador, **sem refresh token**
  (tokens de acesso duram 60 dias e não são renováveis automaticamente), sem
  agendamento nativo do lado do LinkedIn. O agendamento é responsabilidade
  exclusiva da app (Supabase cron + Edge Function). A função
  `refresh_linkedin_token` opera em modo *graceful*: se não existir
  `refresh_token` no Vault (caso padrão neste tier), retorna o `access_token`
  válido sem tentar renovação, ou `{ok: false, error: "reauth_required"}` se o
  token já tiver expirado — em vez de falhar com erro enganoso.
- **Classificação de erros da API do LinkedIn (auditoria 2026-09-19)**: o
  cliente (`packages/linkedin/src/client.ts`) passou a distinguir 401
  (`TokenExpiredError`), 403 (`InsufficientScopeError`), 429
  (`RateLimitedError`, com `Retry-After`) e restantes respostas
  (`LinkedInApiError`, com flag `deterministic`). Antes, 403 virava "token
  expirado" — o que mandava o utilizador reconectar em ciclo quando o problema
  era falta de `w_member_social` — e tudo o que não fosse 401 caía em
  `ambiguous` no módulo partilhado de publicação, incluindo 429 e 400. O efeito
  era pior do que cosmético: uma recusa limpa (nada publicado) ficava registada
  como "o post pode ter saído", bloqueava a chave de idempotência e exigia
  confirmação humana de um post inexistente. O critério agora é o que a API
  respondeu: 4xx fecha como `failed` com `failureKind`; 5xx e falhas sem
  resposta HTTP mantêm `ambiguous`, porque aí a dúvida é real. Limites de taxa
  do LinkedIn são diários (por aplicação e por membro), não são publicados e
  repõem-se à meia-noite UTC — não se faz retry automático de publicação, por
  risco de duplicar o post; a nova tentativa vem do ciclo seguinte da cron.
- **TTL do `oauth_state` (auditoria 2026-09-19)**: o `state` era aceite sem
  limite de idade, portanto uma linha `pending` criada há meses continuava a ser
  uma porta aberta para um `state` que tivesse fugido (histórico do browser, log
  de proxy, URL partilhado). Passou a ter 15 minutos, e é queimado também no
  caminho de recusa.
- **Redação aplicada a dados importados (auditoria 2026-09-19)**: as regras de
  confidencialidade deixaram de valer só para o texto gerado. `Headline` e
  `Summary` vindos do `Profile.csv` passam por `redactImportedProfile` antes de
  serem persistidos — é onde o nome do empregador aparece com mais frequência, e
  até aqui entrava em claro na BD e seguia daí para o prompt da IA.
- **`token_ref` apagado ao iniciar uma reconexão (auditoria 2026-09-20)**:
  `persistOAuthStateBeforeRedirect` põe `status = 'pending'` e
  `token_ref = null` ANTES do redirect para o LinkedIn. Isto é **deliberado** e
  fica aqui registado como decisão, não como efeito lateral. A razão é a
  proteção anti-replay do callback: `linkedin-oauth-callback` só aceita um
  `state` cuja linha tenha `token_ref` nulo, e é essa condição que impede que um
  `code` capturado seja trocado uma segunda vez sobre uma ligação já
  estabelecida. Preservar o `token_ref` antigo "até o novo fluxo confirmar
  sucesso" obrigaria a inventar um segundo campo de estado intermédio e a
  decidir quem o limpa quando o utilizador simplesmente fecha o separador — mais
  superfície para um problema pior do que o que resolve.
  **Custo aceite, e não é zero:** se o utilizador desistir no ecrã de
  consentimento do LinkedIn, fica com a ligação inutilizável apesar de o token
  antigo continuar válido no Vault, e tem de completar uma ligação nova. O
  segredo antigo não é apagado do Vault (fica órfão até ao próximo
  `vault_upsert_secret` com o mesmo nome o substituir), portanto não há perda de
  dados, só de acesso. Mitigação a considerar numa próxima passagem: a UI
  avisar, antes de abrir o LinkedIn, que interromper o fluxo obriga a completar
  a ligação.
- **Cliente Supabase único (auditoria 2026-09-20, CLIENT-02)**: o
  `SupabaseGateway` era construído a cada ciclo de sincronização e cada
  construção chamava `createClient`, ou seja, um `GoTrueClient` novo por ciclo,
  todos com BroadcastChannel e listener de `storage` sobre a MESMA chave de
  sessão. Além do aviso na consola, várias instâncias a disputar a mesma sessão
  podem emitir eventos de auth cruzados e refrescar o token em paralelo. O
  gateway passou a aceitar o cliente já existente e o `syncService` passa-lhe o
  singleton de `authService`. O segundo ponto de instanciação em
  `signInWithLinkedIn` (`getClient() ?? createClient(...)`) foi removido.
- **Erros técnicos não chegam à interface (auditoria 2026-09-20, SYNC-ERR-01)**:
  o `syncService` encaminhava para a UI, em texto cru, o que o Postgres
  devolvia — incluindo `new row violates row-level security policy for table
  "workspaces"`, que expõe nomes de tabelas e o mecanismo de autorização a quem
  não os pode usar para nada. A tradução vive em `apps/desktop/src/lib/syncErrors.ts`
  e é feita por CAUSA (permissão, rede, conflito, erro interno), não por tabela.
  O detalhe original vai inteiro para `console.error` e nunca desaparece.
- **Escritas impossíveis fora do outbox (auditoria 2026-09-20, OUTBOX-02)**:
  `inviteMember`/`removeMember` enfileiravam a entidade `workspace_member`, que
  não existe em `ENTITY_TABLES`, com um payload cujas colunas (`id`, `email`,
  `name`) a tabela `workspace_members` não tem e um `user_id` inventado com
  `crypto.randomUUID()`. A entrada falhava para sempre e, como o `SyncEngine`
  percorre a fila inteira a cada ciclo, reaparecia na interface durante
  qualquer acção posterior sem relação nenhuma. O convite fica local até existir
  um fluxo server-side que resolva o utilizador por email em `auth.users`.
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
- **MFA TOTP (`aal2`) obrigatório para `platform_admins` (hardening 2026-09-25)**:
  a consola de operações (`AdminPage.tsx`), além da guarda `isPlatformAdmin`
  (`public.platform_admins`), passa a exigir sessão cloud em nível `aal2` através
  de `<AdminMfaGate>` (`apps/desktop/src/components/AdminMfaGate.tsx`) e
  `mfaService.ts` (`supabase.auth.mfa.{listFactors, getAuthenticatorAssuranceLevel,
  enroll, challenge, verify, unenroll}`). Em sessão `aal1`, o acesso é bloqueado
  até verificação de código TOTP de 6 dígitos (ou conclusão de enrollment com QR e
  segredo). A tabela `public.scheduler_heartbeats` expõe estado operacional do
  scheduler apenas a `platform_admins` sob RLS. Em modo demo/local sem cliente
  Supabase, o serviço devolve `{ mode: "demo", verified: true }` para preservar
  fluxos offline e testes unitários.
- **Guardrails `RF-05` em BD e `@ghost/mcp-server` (hardening 2026-09-25)**:
  - **Base de dados (`20260923000000_multichannel_publishing_foundation.sql`)**:
    o trigger `trg_enforce_publish_target_rf05_guard`
    (`public.enforce_publish_target_rf05_guard()`, `security definer` com
    `set search_path = public`) bloqueia qualquer `INSERT`/`UPDATE` em
    `public.publish_targets` com `status in ('scheduled', 'publishing')` caso o
    `content_item` não pertença ao mesmo `workspace_id` ou não esteja em
    `('approved', 'scheduled', 'published')`.
  - **`@ghost/mcp-server` (`packages/mcp-server/src/server.ts`)**:
    `assertRf05Publishable` recusa ações de publicação ou agendamento via MCP com
    erro `409` (`RF05_APPROVAL_REQUIRED` / `CONTENT_GATE_REQUIRED`) se o rascunho
    não tiver aprovação humana (`approved` / `scheduled`) ou se o Content Gate
    estiver em `failed` ou `pending`.

## 5. Checklist de segurança (a rever antes de fechar cada tarefa — PLR secção 4)

- [x] `LEAK-01` fechado: outbox transitório em `sessionStorage` com TTL de 30 min, limpeza proativa de `ghost.outbox.v1:*` em `localStorage` e sanitização de `ghost.workspace`.
- [x] MFA TOTP (`aal2`) exigido em sessão cloud para `platform_admins` (`mfaService.ts` + `AdminMfaGate.tsx`).
- [x] Guardrails `RF-05` aplicados na camada de BD (`enforce_publish_target_rf05_guard`) e no `@ghost/mcp-server` (`assertRf05Publishable`).

- [x] Nenhum endpoint de IA sem autenticação e quota testadas (AiGateway +
  Edge Function com JWT e quota antes do token; testes de bloqueio).
- [x] Toda a guarda de idempotência persiste em BD (sugestão de história
  idempotente; upsert com `onConflict: "id"` no sync; `idempotency_key` no AiRun).
- [x] Cifra em repouso no SQLite local (histórias, rascunhos e contactos CRM) —
  `@ghost/local-store`.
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
