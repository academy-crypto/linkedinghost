# Recomendações priorizadas — auditoria de 2026-09-10

> Destinatário: responsável de engenharia (a nomear — `docs/governance.md:13` continua
> `DESCONHECIDO`). Este plano ordena o trabalho **pela capacidade de detetar erros**, não
> pelo volume de código. Evidência de cada item em
> [`auditoria-2026-09-10-relatorio.md`](./auditoria-2026-09-10-relatorio.md); registo de
> issue correspondente em [`issue-tracker.md`](./issue-tracker.md) (secção final).

## Porquê esta ordem

Dos quatro bugs críticos, três são **deriva de contrato** (nome de coluna que não existe,
payload de sync vs política de update, enum não validado) entre camadas que **nenhum portão de
qualidade compara de ponta a ponta** — `packages/domain` ↔ `supabase/migrations` ↔
`supabase/functions`; o quarto (`SYNC-03`) é um módulo inteiro por ligar. A suite está verde
(423/423 medidos por execução nesta sessão) e continua verde com os quatro abertos, porque as
Edge Functions não estão em `tsconfig` nenhum nem na CI, e o único teste de contrato que existe
(`packages/ai-gateway/test/edge-function-contract.test.ts`) compara o domínio com um mapa de
texto da função — nunca com a BD. A demonstração mais incómoda de que o portão falta: esta
auditoria leu a constraint em migrações intermédias, não na que a repôs, e produziu um crítico
falso (§7.6 do relatório).

> **P0-0 (o multiplicador): tornar os contratos verificáveis. Só depois corrigir os bugs.**

Cada item abaixo indica **como se prova** fechado — "arranjar o código" sem prova é
proibido por `docs/governance.md` §2 e pelo PLR §4.

## P0 — Impedir que a classe de bug volte + parar a fuga de controlo

| # | ID | Ação | Ficheiros | Prova de fecho |
|---|---|---|---|---|
| 1 | `TEST-02` | Job `functions` na CI: `deno check`/`deno lint` em `supabase/functions/**` **e** `supabase gen types typescript --linked` (ou `--local`) gerado para `packages/domain/src/db.types.ts`, comparado em teste. | `.github/workflows/ci.yml`, novo `supabase/gen-types.yml` step, novo teste Vitest "contract" | A CI falha ao renomear uma coluna na migração sem tocar na função. |
| 2 | `TEST-02` | Teste de **paridade de enums contra a constraint efetiva**: no job `db-tests` (que já tem Postgres real), ler `pg_get_constraintdef` de `ai_runs_operation_check` e comparar com `AiOperationSchema.options`. **Não** por parse de ficheiros de migração — a linhagem tem três definições da constraint (`20260831000001:11-18` 11 → `20260901000000:33-40` 11 → `20260906000000:99-109` **14**) e foi ler as intermédias que produziu o falso positivo desta auditoria (§7.6). | novo `supabase/tests/database/enum_parity.test.sql` + asserção pgTAP | **Não falha hoje** (a constraint efetiva já tem as 14 — a alegação inicial de `AI-01` foi refutada). Passa a falhar no dia em que o domínio crescer sem migração, que é o caso que interessa. |
| 3 | `AI-01` · `AI-03` | **Não criar migração** — o CHECK já está alinhado (`20260906000000:99-109`). Fazer: (a) validar `body.operation` contra o conjunto **antes** do `callProvider` (`ai-gateway/index.ts:130-136` só valida presença), devolvendo 400; (b) decidir a ordem registo↔gasto — hoje um `insert` que falha (`:240-242`) deixa custo do provedor sem cobrança de quota (`:247-251`); (c) `AI-03`: `OPERATION_PROMPT_VERSIONS` (`:40-54`) não é lido pelo pedido (grava sempre `PROMPT_VERSION`, `:232`) — ou passa a ser usado por operação, ou sai de cena, porque o teste de contrato dá garantia sobre código morto. | `supabase/functions/ai-gateway/index.ts:130-136,205-254` | Teste unitário: `operation` inválida → 400 **sem** chamar `callProvider`; teste de contrato a asserir que a versão gravada em `ai_runs` é a da operação pedida. |
| 4 | `QUOTA-01` | Retirar `aiQuotaMonthlyTokens`/`aiQuotaUsedTokens` do payload do outbox (`store.ts:315-316`) — a quota é **só lida** da cloud. Defesa em profundidade: `revoke update (ai_quota_monthly_tokens, ai_quota_used_tokens) on public.workspaces from authenticated` (ou trigger que só aceita escrita por `service_role`). | `apps/desktop/src/lib/store.ts`, `packages/local-store/src/*`, nova migração, `supabase/tests/database/rls.test.sql` | pgTAP negativo: UPDATE autenticado dessas colunas → erro; teste de store a asserir que o payload **não** contém chaves de quota. |
| 5 | `LINK-01` | Decidir o contrato de `integration_connections` (coluna `expires_at` vs `token_expires_at`) e **quem cria a linha** com `oauth_state`/`code_verifier` antes do redirect. Corrigir o callback para escrever a coluna real e tratar "linha inexistente" como erro acionável, não 403. | `supabase/functions/linkedin-oauth-callback/index.ts:61-115`, `apps/desktop/src/lib/linkedinConnect.ts`, nova migração se for renomear | Teste de contrato (item 1) + integração com Postgres real na CI (`supabase start` é feito no job `db-tests`). |
| 6 | `SEC-01`/`SEC-04` | ✅ **Rotação FEITA (2026-09-10, pelo operador):** credencial de teste revogada no painel do Supabase; a obrigação do `governance.md` §3 está cumprida. **Resta:** (a) decidir purge do histórico (`git filter-repo`/BFG + force-push — destrutivo, aprovação explícita), sabendo que o valor morto continua em `ceb2f92`/`4406966`/`e5397c1` e em `relatorio de problema.md:13`; (b) confirmar se o repo foi público e auditar acessos no período; (c) criar a nova conta de teste **fora** da árvore de trabalho. | painel Supabase (feito) · `git filter-repo` (por decidir) | Feito para a rotação; falta a decisão de purge. |
| 6.1 | (confirmação) | O `AI-01` não precisa de **migração**: o operador leu a constraint **efetiva** na BD de produção via `pg_get_constraintdef` e estão as 14 operações do domínio — exatamente o estado que `20260906000000:99-109` repõe. Migrações **24/24**, Local = Remote, zero pendentes. O item 3 acima passa a ser **só código**, com duas decisões distintas: (a) allow-list antes do `callProvider`; (b) **escolha de arquitetura** na ordem registo↔gasto — *cobrar antes de gastar* vs *gastar e registar com compensação*. Latente hoje: a função não está deployada, logo não há USD em curso; o rate-limit de 10/min limita a exposição. | `supabase/functions/ai-gateway/index.ts:136,211,227-251` | (a) teste unitário 400 sem chamar o provedor; (b) ADR curta a registar a escolha. |

## P1 — Função declarada vs função que existe

| # | ID | Ação | Nota de execução |
|---|---|---|---|
| 7 | `SYNC-03` | ✅ **Decidido (D-01, 2026-09-10): cloud-first.** Remover o `MemoryStore` e ler/escrever directamente no Supabase a partir das páginas; **não** ligar o `packages/local-store`. O trabalho é (a) dar implementação Supabase ao contrato `Store` com *pull* de entidades, (b) estados loading/erro/vazio em cada uma das 15 páginas, (c) retirar o outbox do caminho crítico — o que fecha `QUOTA-01` como efeito colateral e torna `SYNC-04` um won't-fix por decisão. | Consequências detalhadas em `docs/issue-tracker.md` §D-01. É o maior ciclo desta lista: mexe na camada de dados de toda a app. |
| 8 | `SEC-05` | Validar sessão no `linkedin-oauth-callback` (`auth.getUser` do chamador + comparação com o dono do workspace do registo de state) — implementa o RF-01 que o próprio ficheiro declara. | Bloqueante para deploy público desta função. |
| 9 | `AI-02` | Tornar a quota mensal de facto: coluna `quota_period` (ex. `2026-09`) + incremento atómico via RPC (`update … set ai_quota_used_tokens = ai_quota_used_tokens + $delta`) em vez de read-modify-write. Índice **único** parcial em (`workspace_id`,`idempotency_key`). | Teste pgTAP: dois inserts concorrentes com a mesma chave → um falha. |
| 10 | `SYNC-04` | Definir o contrato do outbox: ou o `SyncEngine` aceita *stubs* com hidratação (`hydrate(entity,id) → row`), ou os repositórios deixam de enfileirar payloads parciais. Escolher **um** e apagar o outro caminho. | Dependente do item 7. |
| 11 | `TEST-02` | Testes de componente para as 15 páginas (a começar por Login/Onboarding/Dashboard, que o e2e já exercita) + 2.º spec e2e do caminho de publicação. | O e2e atual é 1 ficheiro de 68 linhas: cobre arranque, não o produto. |
| 12 | `DEPLOY-02` | Extrair `supabaseConfig()` partilhada (um único módulo com a validação do DEPLOY-01) usada por `authService.ts`, `syncService.ts` e `linkedinConnect.ts`. Hoje a cópia de `syncService.ts:26-30` não valida nada. | Teste: URL malformada → mesma mensagem nas três entradas. |
| 13 | `E2E-02` | Dar ao E2E um caminho que toque na cloud: spec com credenciais reais de um projecto Supabase de teste (CI com `supabase start` — o runner do job `db-tests` já o faz) e asserção de que o `SyncEngine` escreve de facto; **ou** renomear o spec actual para o que ele é (`onboarding-demo.spec.ts`) e escrever no README/`governance.md` §2 que o E2E é demo-only. Não deixar o nome "fluxo completo… sync" a sugerir prova de cloud (`onboarding.spec.ts:4-7`). | Um E2E que falha se o `DemoGateway` for removido; ou grepa que nenhum doc chama "prova de sync" ao job E2E. |

## P2 — Coerência e durabilidade

- `RBAC-02` — aplicar `or owner_id = auth.uid()` também ao `workspace_owner_update`, ou (melhor) passar o trigger de membro para `BEFORE INSERT` para eliminar a janela que originou o RLS-01.
- `SYNC-05` — cap de tentativas + *dead-letter* por entrada do outbox; hoje `runOnce(limit=100)` relê sempre as 100 mais antigas → uma entrada venenosa bloqueia a fila indefinidamente.
- `CONTENT-01` — enfileirar `content_gate_result` ou relaxar o caminho de estados `ready+` no sync; hoje o gate não sincroniza e o trigger RF-03 reprova o upsert.
- `DATA-03` — alinhar `workspace_members` (sem `id`/`updated_at` na DB), `billing_requests` (`receiptUrl`/`receiptStoragePath` sem coluna), `contact.tier` (1..3 vs 1..5) e o caso de acrónimos do `camelToSnake` (`lastDMAt` → `last_d_m_at`).
- `DEPLOY-03` — adicionar `[functions.<nome>] verify_jwt = false` ao `config.toml` para as 4 funções, espelhando o `--no-verify-jwt` de produção (hoje o OAuth callback não é testável em `supabase start`).
- `NAV-01` — decidir: usar `@tanstack/react-router` (deep-link, voltar, estado no URL) **ou** remover a dependência e documentar a navegação por estado. O rewrite SPA do `vercel.json` só faz sentido com router.
- `HYG-01` — limpar a árvore: adicionar `_lixo_modulos/` ao `.gitignore`, apagar `supabase.zip`
  e `$USERPROFILE\supabase\`, e **não** commitar `.env*` como está (a regra por commitar
  sobrepõe-se ao `!.env.example` da linha 19).
  ⚠ **Correção a esta recomendação (2026-09-10):** a versão anterior mandava "versionar o
  `relatorio de problema.md`, que é a fonte declarada do loop". Isso **re-publicaria um
  segredo**: o ficheiro, hoje não versionado, contém o literal de credencial na linha 13 — o
  mesmo valor que o `SEC-04` removeu da documentação tracked. Ordem obrigatória: **(1)** rotação
  da credencial pelo operador (`SEC-01`), **(2)** redigir a linha 13 do ficheiro, **(3)** só
  então versionar (idealmente como `docs/spec-original-2026-09.md`, para não perder a
  proveniência). Antes da rotação, qualquer commit deste ficheiro alarga a exposição.
- `SEC-06` — `permissions:` explícito e mínimo no `ci.yml` (hoje não existe bloco → herda a política do repo) e política de `Access-Control-Allow-Origin` restrita aos domínios Vercel em vez de `*`.

## P3 — Qualidade de forma (não bloqueiam nada)

`DOC-03` (corrigir `.env.example`), `UI-04` (decisão escrita sobre os 2 `rounded-full`),
nomes que mentem (policy `workspace_members_select` na tabela `workspaces`;
`store.ts:813 const plan = ws.persona`), `Quota` como tipo de domínio partilhado
(4 sítios onde hoje há literais), `SessionContext { workspaceId, accessToken }` para
substituir o `accessToken?: string` que atravessa 4 módulos, e `_shared/` nas Edge
Functions (CORS + validação de JWT copiados 4×).

## O que **não** fazer primeiro

- Não deployar as Edge Functions antes dos itens 3, 5 e 8 — colocá-las em produção com
  `LINK-01`/`AI-01` vivos converte bugs latentes em incidentes visíveis a utilizadores
  (e a quota não cobrada do `AI-01` passa a ter custo real em USD).
- Não "corrigir" o README a dizer que as fases estão concluídas sem fechar `SYNC-03`:
  a afirmação anterior estava errada exatamente por isso.
- Não correr `supabase db reset --linked` sem backup (o incidente de 2026-09-06 em
  `issue-tracker.md` §SCHEMA-01 apagou a produção por correr da pasta errada).

## Estado documental no fim desta sessão

| Ficheiro | Ação |
|---|---|
| `README.md` | **corrigido** — stack real (sem router/TipTap/shadcn/SQLite ligado), tabela de fases com o significado de "Concluída", pré-requisitos de `.env`, `dev:web == dev:desktop` |
| `docs/deploy.md` | **criado** — web vs desktop, env vars reais por superfície, secrets por função, sequência de deploy, assimetria `verify_jwt`, checklist pós-deploy |
| `docs/supabase-setup.md` | **reescrito** — 24 migrações, 4 funções, 30 asserções pgTAP, caminho certo, aviso dos bugs abertos |
| `docs/governance.md` | **actualizado** — URL público Vercel, tipo da app, ações de segurança vencidas, data da revisão |
| `docs/issue-tracker.md` | **actualizado** — 4 linhas com literal de credencial redigidas, SEC-01 reaberto como SEC-04, nova secção com 24 issues da auditoria (+1 `SYNC-06` aberto na execução do D-01: 14 campos do domínio sem coluna, medido contra as migrações), correções DATA-02/SCHEMA-01/DEPLOY-01 e re-verificação por execução (baseline actual **431/431**) |
| `docs/auditoria-2026-09-10-relatorio.md` | **criado** — relatório completo por especialidade, com evidência |
| `SECURITY.md`, `docs/SECURITY.md`, `docs/README.md`, PRD/PLR duplicados | **por decidir** — escolha do canónico (ver eixo Documentação, item 8) |
| `docs/threat-model.md`, `security-reports/*`, `docs/progress-log.md`, `docs/frontend-modules.md` | **por rever** — não auditados linha a linha nesta sessão |
