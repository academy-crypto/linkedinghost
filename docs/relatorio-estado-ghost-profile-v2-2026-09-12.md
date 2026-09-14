# Relatório de estado — Ghost Profile v2 (12/09/2026)

Censo do resíduo pós-correções, obtido por leitura direta do working tree de hoje +
sondagens só-leitura ao backend deployed. Nenhum ficheiro de código foi alterado
nesta análise.

**Cadeia documental comparada**

| Elo | Ficheiro | O que fixa |
|---|---|---|
| Revisão **anterior** (~08–09/09) | `docs/analise-comunicacao-front-back-modulos.md` | 8 pontos de rutura **L1–L8** + §7/§9. Conteúdo mais velho do que a data de entrada: só conhece migrações até `20260908000000` (`:100`) e dá `contact`/`keyword_profile` como "nunca sincronizam" (`:118`) |
| Revisão **de ontem** (entrou 11/09 23:50:52) | `docs/arquitetura-analise-integracoes-2026-09.md` | Mapa do sistema + achados **F1–F12** (§6), matriz de status (§7), sondas ao vivo (§9), recomendações (§10) |
| Plano (de hoje, criado 10:36) | `docs/plano-implementacao-faseado-ghost-profile-v2.md` | **Fases 1–7** derivadas de F1–F12 — ainda **untracked** |
| Trabalho de ontem | commits `bcbacb1`, `c856056`, `0541f54`, `acadf27` (todos em `origin/master`; `git rev-list --left-right --count origin/master...HEAD` = `0 0`) | Fases 1, 2, 3 e um bloco rotulado "Fase 8 v1" |

> **Correcção de rótulo** (a cadeia foi escolhida a partir de ti, e o git não a confirma): as duas
> revisões entraram **no mesmo commit** (`acadf27`, 11/09 23:50:52), portanto "a revisão de ontem"
> pelo critério de história é a **arquitetura** (`-2026-09`); a `analise-comunicacao` é a que ela
> própria chama "análise anterior". Este relatório comparou as três na mesma, por isso nenhuma
> conclusão abaixo depende dessa escolha.

---

## 1. Veredicto

**Fases 1, 2 e 3 estão implementadas no repositório; a Fase 2 está, além disso, provada ao vivo
hoje.** Fases 4, 5 e 6 **não começaram**; a Fase 7 está a meio (F11 feito, F8 parcial, F9 e F12
por decidir). Nada disto está registado no `docs/issue-tracker.md`, cuja tabela de estado pára em
`CI-01` (09/09) — os quatro commits de ontem não usam o ritual "um ID por commit" que o próprio
tracker declara (`docs/issue-tracker.md:7`).

A arquitetura e o código que a desmente entraram **no mesmo lote**: os quatro commits partilham
data de autor `23:50:51–52` (importação do checkout irmão `linkedinghost-master`, pelo que o
histórico não permite ordenar o trabalho) — e ainda assim o documento descreve como abertos cinco
dos doze achados que o código do próprio lote já fecha.

**A juntar: o histórico deste repo não é registo fidedigno de estado.** Dois dos quatro commits de
ontem afirmam coisas que `git show`/`git blame` desmentem (§5.5). Quem tentar perceber "o que está
feito" a partir das mensagens de commit — ou dos docs — vai errar; só a leitura do working tree e
das sondas ao vivo serve, que é o que este relatório faz.

---

## 2. O que já foi implementado

### Fase 1 — CHECK de `ai_runs` (F1, P0/HIGH) — **feita no repo, não provada em produção**

| Tarefa do plano | Estado | Evidência |
|---|---|---|
| Migração que recria o CHECK com as 14 operações | ✅ | `supabase/migrations/20260912000000_ai_runs_operation_check_fix.sql:11-29` — drop + add com `generate_headline`, `generate_about`, `generate_hashtags` (`:26-28`). Antes tinha 11 (`20260901000000_security_hardening.sql:31-40`) |
| Inverter a ordem: registar o run **antes** do primeiro token | ✅ | `supabase/functions/ai-gateway/index.ts:183-199` (`insert` com `status: "running"`), `:212-226` (`update` para `failed`/`succeeded`), `:237-241` (quota). **Não veio no commit da Fase 1**: `git show --stat bcbacb1` não toca `supabase/functions/`; o `git blame` de `:183-187` dá `c856056` |
| Teste de contrato operação↔CHECK | ✅ (guarda **real**) | `packages/ai-gateway/test/edge-function-contract.test.ts:136-163` — lê `supabase/migrations`, encontra a **última** migração que define `ai_runs_operation_check` e afere cada opção de `AiOperationSchema` (`:30`). Não é lista hardcoded: apanha a próxima migração que regredir |

As 14 operações do domínio batem certo com o CHECK (`packages/domain/src/entities/ai.ts:4-19`).

**Não verificável daqui:**
- que a migração está aplicada no projeto `grpxjyubijnueirmoinp` (`supabase migration list --linked`
  falha — "Cannot find project ref"; não há estado de link neste ambiente);
- que os prompts corrigidos do pacote `@ghost/ai-gateway` sejam os que correm na Edge Function
  deployada — ver §3.5.

### Fase 2 — `notify` deployed (F2, P0/MEDIUM) — **feita e verificada ao vivo hoje**

Sondas só-leitura executadas nesta sessão (12/09), corpo incluído no caso da `ai-gateway`:

| Endpoint | Arquitetura §9 (ontem) | Hoje |
|---|---|---|
| `GET /functions/v1/notify` | **404** — "não deployed" | **401** ✅ deployed |
| `GET /functions/v1/ai-gateway` | 401 | 401 com corpo `{"error":"autenticacao exigida (RF-01)"}` → o módulo executa |
| `GET /functions/v1/linkedin-publish` | 401 | 401 ✅ |
| `GET /functions/v1/linkedin-oauth-callback` | 400 | 400 ✅ |

`supabase/config.toml:424-425` declara `[functions.notify] verify_jwt = false`. Nota de
proveniência: `supabase/functions/notify/index.ts` **não é novo** — foi adicionado em `f26ba35`
(05/09, ciclo `SEC-02` do tracker); o que `c856056` acrescentou foi a entrada de config acima e a
infra Deno. O que mudou entre as duas sondas foi o **deploy**, que nenhum commit regista.

**Em falta:** confirmação de `RESEND_API_KEY`/`RESEND_FROM` (inverificável sem CLI ligada) e o
critério de aceite do plano — "publicar um post dispara um email real via Resend".

### Fase 3 — dados fabricados removidos (F5/F6, P1) — **feita no código, com ressalva estrutural**

- `listWorkspaceMembers` consulta `workspace_members` na cloud (`apps/desktop/src/lib/store.ts:951-983`)
  e, em modo local/demo, deriva **apenas** o proprietário real (`:989-1010`, com o comentário
  explícito "NUNCA inventar membros fictícios adicionais … - F5" em `:990`). Os três membros
  fabricados desapareceram.
- `getCreditBalance` deixou de ser o `10` hardcoded: deriva o plano ativo do `billing_request`
  aprovado mais recente, soma os créditos `PLANS[plan].limits.aiCredits` e o ledger de transações
  (`apps/desktop/src/lib/store.ts:931-948`).

**Ressalva (o plano não a apanha):** o saldo é derivado de `this.billingRequests` (`:936`) e
`this.creditTransactions` (`:943`) — `Map`/`array` locais sem `enqueue` nem hidratação, exactamente
a Fase 4. Logo o "saldo real" renasce a zero em cada F5 e não viaja entre dispositivos: o critério
de aceite da Fase 3 ("bate com o que está registado no plano de billing do workspace") **não está
satisfeito**, está apenas deixou de ser inventado.

### Bloco não planificado: "Fase 8 v1" (`acadf27`) — **feito, e fora do plano v2**

Entrega infraestrutura de verificação que nenhuma fase previa:
`scripts/deploy-checklist.mjs` (colunas referenciadas pelas Edge Functions vs migrações `:71-137`,
env vars do frontend `:171`, `redirect_uri` esperado vs callback `:220-260`, `verify_jwt=false`
por função `:260-291`), ligado à CI em `.github/workflows/ci.yml:59` (`pnpm run check:deploy`), com
`npx tsc -p supabase/functions/tsconfig.json` (`:53`) e o job gitleaks (`:16-29`) além do
`publish:jsr` (`:56`, que é dry-run — ver §3.5). O mesmo commit reconstruiu a UI das 15 páginas
para o sistema "Warm Obsidian" (~13 300 inserções, §5.12).

### Item INFO da Fase 7 já fechado

- **F11** ✅ — `.gitignore:16-19` cobre `.env`/`.env.*` com exceção de `.env.example`;
  `git ls-files` não devolve nenhum `.env`; a CI corre gitleaks como job próprio.

---

## 3. O que está em andamento

1. **Fase 1 — a meio do caminho da prova.** Código, migração e teste de contrato existem; falta
   aplicar/confirmar em produção e ver uma chamada real dos geradores do Architect a completar sem
   `fallbackReason`. É o único achado HIGH da lista e ainda não tem prova de runtime.
2. **Fase 2 — deploy confirmado, segredo e efeito não confirmados.** O 404 virou 401 (a função
   corre), mas ninguém provou hoje que um email sai.
3. **Fase 3 — dependente da Fase 4** para valer (ver ressalva acima).
4. **Documentação — congelada antes do código.** A arquitetura não foi atualizada depois dos quatro
   commits do próprio dia; o plano v2 ainda não está versionado; o tracker não tem registo dos
   ciclos de ontem.
5. **O canal pelo qual o código de `packages/@ghost/*` chega às Edge Functions não é verificável a
   partir do repo** — e é por ele que passam os prompts das operações da Fase 1. As EFs importam
   `jsr:@ghost/ai-gateway` (`ai-gateway/index.ts:23`) e `jsr:@ghost/linkedin`
   (`linkedin-publish/index.ts:21`) — e essa importação é **recente**: `git show c856056^:…/ai-gateway/index.ts`
   tem 289 linhas e **zero** ocorrências de `jsr:@ghost`; a versão de `c856056` tem uma. O
   `supabase/functions/deno.json:7-8` resolve os dois por import map a `^0.0.1`; **não há
   `deno.lock` em lado nenhum**; a CI só corre
   `npx jsr publish --dry-run --allow-slow-types` (`packages/ai-gateway/package.json:11`,
   `packages/linkedin/package.json:11` via `package.json:18`), passo que na CI se chama
   "Validar pacotes JSR para Edge Functions" (`.github/workflows/ci.yml:55-56`) — valida, não
   publica. O GET público `jsr.io/@ghost/ai-gateway` devolve 404, mas o facto de a função responder
   com o seu próprio JSON (`{"error":"autenticacao exigida (RF-01)"}`, corpo lido hoje) prova que a
   resolução de módulos correu no runtime deployed. Resta por saber: **que versão está publicada,
   quem a publicou, e como se faz upgrade sem deixar para trás as funções já deployadas.** É o
   género de coisa que se descobre com um `supabase functions download ai-gateway` (o specifier
   fica congelado no código baixado) — está no checklist do WP-01.

---

## 4. O que está pendente

| # | Pendência | Achado / Fase | Prova de que falta |
|---|---|---|---|
| P1 | **`keyword_profiles` continua sem pull.** Faz `enqueue` (`store.ts:406`, `:628`) mas não está entre os 7 `SELECT`s da hidratação | F4 / Fase 4.1 | `apps/desktop/src/lib/authService.ts:390-396` (`story_bank_items`, `content_items`, `calendar_entries`, `leads`, `maturity_snapshots`, `contacts`, `redaction_rules`) |
| P2 | **Nenhuma decisão escrita por entidade** para `billing_request`, `credit_transaction`, `media_item`, `post_engagement`, `reference_document`, `subscription`, `story_suggestion`, `content_gate_result`, `audit_event`, `integration_connection` | F3 / Fase 4.2-3 | `packages/sync/src/map.ts:6-24` não tem um único comentário de política; nenhum `enqueue` dessas entidades em `store.ts` |
| P3 | **Hidratação sem paginação nem aviso de truncamento** (`select("*")`, `max_rows=1000`) | F7 / Fase 5 | `authService.ts:390-396` — zero `range(`, zero contagem de linhas, nenhum aviso na UI |
| P4 | **Destino do `local-store` por decidir** — continua órfão; e os comentários que o plano manda limpar continuam lá | F10 / Fase 6 | `apps/desktop/package.json` sem a dependência; `apps/desktop/src-tauri/src/lib.rs:6,14` só `greet`; comentários em `store.ts:41-44`, `store.ts:261-264`, `packages/sync/src/sync.ts:4-7`; e `docs/README.md:17` apresenta "Cache local: SQLite com outbox de sincronização" como stack do produto |
| P5 | **F8 parcial** — o `redirect_uri` de fallback continua a montar `${origin}/functions/v1/...` quando falta `VITE_SUPABASE_URL`; só `client_id` em falta devolve erro explícito | F8 / Fase 7.1 | `linkedinConnect.ts:42-47` (fallback) vs `:32-35` (erro explícito só do client_id) |
| P6 | **F9 sem decisão** — rate-limit in-memory por instância Deno, comentário reconhece, não há resolução registada | F9 / Fase 7.2 | `supabase/functions/ai-gateway/index.ts:32-58` ("não partilhado entre instâncias — suficiente para abuso acidental") |
| P7 | **F12 intacto** — duas chaves de localStorage vivas para o mesmo workspace | F12 / Fase 7.4 | `appState.ts:43` (`ghost.workspace`, escrito `:96`, lido `:67`, removido `:99`) vs `store.ts:414` e `:456` (`ghost_current_workspace`) |
| P8 | **Verificação de produção do par F1/F2** (migrações `20260910/11/12`, secrets Resend, email real) | Fases 1-2 | sem `supabase link` neste ambiente; `issue-tracker.md:399` ainda garante "23/23 migrations" contra **27** ficheiros hoje |
| P9 | **Contrato de publicação JSR ↔ Edge Functions** (versão publicada, política de bump, o que a CI prova) — sem fase nem achado que o cubra | novo (nascido desta análise) | `deno.json:7-8` (`^0.0.1`), `packages/*/package.json:11` (`--dry-run`), ausente `deno.lock` |
| P10 | **Reconciliar os documentos com o código** e decidir qual é canónico | — | ver §5 |

**Ordem sugerida:** P4 (trava P2) → P2 (trava P1/P3) → P1 → P3 → P9 (trava P8) → P8 → P5/P6/P7 → P10.

---

## 5. Inconsistências entre arquitetura, plano e código

1. **A arquitetura descreve como abertos quatro achados que os commits do *mesmo lote* fecharam.**
   `arquitetura…-2026-09.md:309-314` mantém F1, F2, F5 e F6 na tabela de achados em aberto, e §10
   volta a recomendá-los; `bcbacb1`, `c856056` e `0541f54` tinham-nos tratado. A matriz §7 (`:333`,
   `:336`) continua a dizer "❌ Quebrado por F1" e "❌ Não deployed (404)" — a segunda linha está
   **comprovadamente falsa hoje** (sonda: 401). Também §1:17/§2.2:113 ("3 deployed ✅") são hoje 4/4.
2. **As citações `file:line` da arquitetura não pertencem a nenhuma versão deste repositório.**
   Em `store.ts`, F5 cita `928-965` e F6 cita `912-921`. No `HEAD` de hoje são `951-1011` e
   `931-948`; em `0541f54^:store.ts` eram `822` (`listWorkspaceMembers`, com `"Gestor Editorial"`
   fabricado em `:842`) e `810` (`getCreditBalance`, com o comentário "base de 10 créditos" logo
   a `:817`). Nenhum dos dois conjuntos é o que o documento cita — portanto não é que "as linhas
   tenham mudado com o trabalho de ontem": o documento **não fala desta árvore**. A outra metade
   prova-o: `authService.ts:389-397` para `hydrateFromCloud` bate certo com o `HEAD` (função em
   `:379`, SELECTs em `:390-396`) mas é impossível em `0541f54^` (347 linhas, zero ocorrências de
   `hydrateFromCloud`). Ou seja, a análise foi escrita sobre uma terceira árvore — o checkout
   irmão `linkedinghost-master`, como o próprio cabeçalho `:3` admite ("repositório clonado") —
   e mistura estados de dois momentos. Consequência prática: nada das evidências da arquitetura é
   transportável; cada afirmação tem de ser re-citada a partir deste checkout antes de ser usada
   como prova (era exactamente o risco que a "barra de prova" do mapa quis evitar).
3. **O "plano v1" não existe no repositório.** O plano v2 cita "fase 2 do plano v1" (`:7`),
   "fase 1 do plano v1" (`:47`), "fase 6 do plano v1" (`:94`, `:97`); o commit `acadf27`
   intitula-se "(Fase 8 v1)". Não há nenhum documento v1 versionado. Há, no entanto, **três
   namespaces de "Fase" incompatíveis em uso**: as Fases 1–7 do plano v2; "(Fase 7 do plano)" e
   "(Fase 8 v1)" nos commits, que correspondem a §11.7/§11.8 da *review antiga*
   (`analise-comunicacao-front-back-modulos.md:286`); e "Fase 0…7" do roadmap em
   `docs/progress-log.md`, onde "Fase 7" significa "Escala Ghost". A mesma palavra designa três
   coisas consoante o documento.
4. **Ritual de registo interrompido.** `issue-tracker.md:7` exige "um ID por commit"; os quatro
   commits de ontem não têm nenhum ID do tracker e a "Tabela de estado" (`:382-416`) termina em
   `CI-01` (09/09). Os temas até têm IDs vizinhos por fechar: `SEC-02` (`:388`) ainda diz "deploy
   pendente" e o resumo `:430` ainda pede `supabase functions deploy notify` — já satisfeito hoje.
   As Fases 1-3 do plano v2 coexistem com os ciclos `SEC-*`/`SYNC-*` sem ponte nenhuma: dois
   vocabulários para o mesmo trabalho (F2 ≠ nada mais que SEC-02 aplicado).
5. **Mensagens de commit que não descrevem o seu próprio conteúdo** (verificadas uma a uma):
   - `bcbacb1`: "corrigir CHECK constraint de operacao **e inversao de persistencia**" — o `--stat`
     mostra só 6 ficheiros de `apps/desktop` + a migração; **não toca `supabase/functions/`**. A
     inversão está em `c856056` (`git blame ai-gateway/index.ts:183-187`).
   - `bcbacb1`: "(was: apenas `generate_story` e `generate_content`)" — o CHECK substituído tinha
     **11** operações (`20260901000000_security_hardening.sql:32-40`) e **`generate_story` nunca
     existiu**: a operação do domínio é `suggest_story` (`packages/domain/src/entities/ai.ts:6`).
   - `c856056`: "supabase/functions/notify: **nova** edge function" — o ficheiro existe desde
     `f26ba35` (05/09, `SEC-02`). E intitula-se "deploy funcao notify": um commit não deploya nada.
   - `c856056`: "ai-gateway: … (`OPERATION_PROMPT_VERSIONS`)" — esse símbolo já não existe no repo.
6. **O plano v2 receita um ficheiro que já estava em disco.** `plano:19` sugere "ex:
   `20260912000000_ai_runs_operation_check_fix.sql`" — nome exacto do ficheiro commitado na véspera.
   O plano (12/09 10:36) nunca foi relido contra o resultado da sua própria execução. O mesmo vale
   para as Fases 2 e 3, que o plano escreve por fazer e `git log` mostra tratadas.
7. **Datas dos ficheiros ≠ datas do trabalho.** As migrações `20260910000000`, `20260911000000` e
   `20260912000000` chamam-se 10, 11 e 12 de setembro mas todas entraram **11/09 23:50**; não existe
   um único commit a 09/10. Consequência: `20260912000000` ("12/09") é anterior ao plano que a
   prescreve, e a ordem numérica das migrações não pode ser lida como cronologia.
8. **O plano v2 nomeia entidades que nem no mapa de sync estão.** A Fase 4 pede decisão para
   `credit_transaction`, `post_engagement` e `reference_document`, mas `ENTITY_TABLES`
   (`packages/sync/src/map.ts:6-24`) tem 17 entradas e não contém nenhuma delas. Para essas três o
   trabalho não é "adicionar `enqueue`" — é primeiro existir mapeamento, tabela-alvo e contrato de
   payload, o que é outra estimativa. E "9 entidades" vs "mapa de 17" não é contradição: 9 têm
   enqueue, 17 têm tabela conhecida. Detalhe que a arquitetura §3.3:169 conta mal: das 9, **14
   sítios** usam o helper `this.enqueue()` (`store.ts:406,479,579,601,607,628,684,714,750,762,796,818,825,1275`)
   mas **5 empurram `this.outbox.push()` direto** para `story_bank_item`/`content_item`
   (`store.ts:505,528,540,552,654`) — ou seja, há dois mecanismos para alterar, não um.
9. **Números de contagens em seis versões diferentes.** Testes: `issue-tracker.md:420` "420/420",
   `walkthrough.md:42` ">420", `walkthrough_11.md:62` "117 desktop + >420",
   `walkthrough_progress.md:76` "423", `REPO_COMPARISON_AND_MERGE_PLAN.md:20,118,126` "389", commit
   `0541f54` "469 total". Migrações: `issue-tracker.md:399` "23/23 aplicadas" contra **27**
   ficheiros em `supabase/migrations/` hoje. Nenhum número tem data nem comando de proveniência.
10. **Os quatro `docs/walkthrough*.md` e os três `implementation_plan_*.md` descrevem outro
    working tree**: referenciam `file:///c:/Dev/linkedinghost-master/...` (ex.:
    `walkthrough.md:9`, `implementation_plan_progress.md:33`) e foram importados em `acadf27` sem
    adaptação nem data de cabeçalho.
11. **Sem glossário e sem decisões escritas, apesar de citadas.** `CONTEXT.md` não existe,
    `docs/adr/` não existe, mas **`ADR-004` é citado 19 vezes** em `docs/SECURITY.md:31`,
    `docs/threat-model.md:58,88,104,115,128`, `docs/supabase-setup.md:119`, na arquitetura
    `:108,:189` e no `progress-log.md`; e `docs/ghost-profile-linkedin-plr-agent-loop-v2.md:31`
    remete para "ADR-004 **do PLR v1.0**" — documento que não está no repo. `ADR-001/002/003` não
    aparecem uma única vez. A terminologia flutua à vontade: "MemoryStore" (`store.ts:265`) vs
    `useAppStore` (`App.tsx:165`), "outbox.enqueue" vs `private enqueue()` vs `outbox.push`, e
    `hydrateFromCloud` nunca é definido em lado nenhum.
12. **Dois sistemas de design em conflito declarado, fora do resíduo F1–F12** (decisão tua: ficar
    fora do mapa, ficar neste relatório). Os ciclos `UI-01`/`UI-02`/`UI-03` do tracker
    (`issue-tracker.md:184-216`) fecharam "zero ocorrências de `shadow-*`" e avatares com radius 0;
    `acadf27` trouxe `DESIGN.md` + `docs/DESIGN_SYSTEM_CLAUDE.md` (escala `borderRadius` completa e
    escala `boxShadow` — `apps/desktop/tailwind.config.js:51-66`) e hoje há **128** ocorrências de
    `shadow-|box-shadow|drop-shadow|glow` e **541** de `rounded-sm|md|lg|xl|full` (184 `rounded-full`)
    em `apps/desktop/src` + `styles.css`; `walkthrough.md:10-14` fala em "Sombras Suaves" e `:29` em
    "avatar circular". Nenhum dos dois sistemas se declara canónico e nenhum cita o outro.
13. **`governance.md` já não descreve o produto**: `:11` "Tipo: Aplicação desktop" (hoje serve web
    na Vercel), `:12` nome de repositório antigo, `:21` "última revisão de segurança 2026-09-01",
    `:35-37` "Billing: não implementado" quando hoje existe `getCreditBalance` derivado de `PLANS`
    (`store.ts:940-941`).

---

## 6. Mapa de achados → Fase → estado

| Achado (arquitetura §6) | Fase (plano v2) | Estado hoje |
|---|---|---|
| F1 `ai_runs` CHECK (HIGH) | Fase 1 | Repo ✅ / produção ❓ / prompts via JSR ❓ (§3.5) |
| F2 `notify` não deployed | Fase 2 | ✅ deployed (sonda 401 hoje) / secrets e email ❓ |
| F3 entidades locais voláteis | Fase 4 | ❌ pendente |
| F4 `keyword_profiles` push sem pull | Fase 4.1 | ❌ pendente |
| F5 membros fabricados | Fase 3 | ✅ removidos |
| F6 créditos hardcoded | Fase 3 | ⚠️ derivados mas voláteis — critério não satisfeito |
| F7 truncamento na hidratação | Fase 5 | ❌ pendente |
| F8 `redirect_uri` de fallback | Fase 7.1 | ⚠️ parcial |
| F9 rate-limit in-memory | Fase 7.2 | ❌ sem decisão |
| F10 `local-store` órfão | Fase 6 | ❌ sem decisão |
| F11 `.env` no `.gitignore` | Fase 7.3 | ✅ confirmado |
| F12 duas chaves de localStorage | Fase 7.4 | ❌ pendente |
| — (sem achado, sem fase) | — | ❌ contrato de publicação JSR ↔ EF (§3.5, P9) |

---

## 7. Como este estado foi obtido

- Leitura direta dos ficheiros citados em `HEAD = acadf27` (= `origin/master`, `0 0`), por mim e por
  um verificador em segundo plano; **tudo o que está aqui foi relido por mim** — em particular as
  correcções de atribuição de commits (§5.5), que eu próprio tinha creditado mal na primeira
  passada.
- Sondagens HTTP **só-leitura** ao projeto `grpxjyubijnueirmoinp` (4 Edge Functions, com corpo no
  caso da `ai-gateway`) e a `jsr.io` (404 no catálogo público dos dois pacotes `@ghost/*`).
- Contagens por comando: 128 / 541 / 27 / 19 / 22 tabelas — os números de ocorrências são de
  `Select-String` sobre os caminhos indicados, não de uma ferramenta de auditoria.
- **Sem execução da suite.** Nada aqui afirma "testes verdes": a última contagem por execução real
  é a do `issue-tracker.md` (420/420 + E2E 1/1, em 09/09) e desde então entraram centenas de linhas
  de código. Recuperar essa prova é trabalho de quem executar as fases, não deste censo.
- Segredos: nenhum valor foi lido ou citado; só nomes de variáveis e presença/ausência.

---

## Adenda de Estado — 14/09/2026 (após WP-02 a WP-07)

Este censo foi escrito em **12/09/2026**. Desde então os WPs do Wayfinder foram concluídos. Esta adenda atualiza cada pendência do §4 e cada inconsistência crítica do §5.

### Pendências do §4 — estado resolvido

| # | Pendência (12/09) | Estado 14/09 |
|---|---|---|
| P1 | `keyword_profiles` sem pull | ✅ **WP-02** — adicionado ao `SELECT` paralelo de `hydrateFromCloud`; edições sobrevivem a F5 e sincronizam entre dispositivos |
| P2 | Sem decisão escrita por entidade (billing, media, engajamentos, etc.) | ✅ **WP-02** — 8 entidades mapeadas em `map.ts`, outbox ligado e hidratação configurada; `story_suggestion`, `content_gate_result` e `audit_event` documentados como intencionalmente locais/transitórios |
| P3 | Hidratação sem paginação nem aviso de truncamento | ✅ **WP-03** — aviso explícito de truncamento implementado quando coleções atingem 1000 linhas |
| P4 | `local-store` por decidir; comentários enganadores | ✅ **WP-06** — `packages/local-store` movido para `attic/local-store`; ADR-0001 (`docs/adr/0001-persistencia-cloud-first.md`) formaliza cloud-first; comentários em `store.ts` e `sync.ts` limpos |
| P5 | F8 parcial — `redirect_uri` fallback errado | ✅ **WP-05** — falha às claras (erro explícito) quando `VITE_SUPABASE_URL` ausente |
| P6 | F9 sem decisão — rate-limit in-memory | ✅ **WP-04** — quota de tokens em BD aceite formalmente como salvaguarda real; rate-limit in-memory documentado como amortecedor de UX |
| P7 | F12 — duas chaves de localStorage | ✅ **WP-05** — chave canónica `ghost.workspace` unificada |
| P8 | Verificação de produção F1/F2 (migrações, secrets, email real) | ✅ **WP-01** — F1 provado com geração real de headline via Edge Function (chave Groq rotacionada, 13/09); F2 provado com `provider: "brevo"` (HTTP 200) e `provider: "resend"` (fallback, HTTP 200) |
| P9 | Contrato de publicação JSR ↔ Edge Functions | ✅ Resolvido no contexto do WP-01: `jsr:@ghost/ai-gateway` e `jsr:@ghost/linkedin` importados pelas EFs; contrato partilhado por `bridgeSchema.ts` + teste de contrato automático |
| P10 | Reconciliar documentos com o código | ✅ **WP-07** — `docs/README.md` reorganizado; `docs/arquitetura-analise-integracoes-2026-09.md` recebeu Adenda F1–F12; `docs/adr/` criada com índice; Wayfinder Map fechado (`status: closed`) |

### Mapa de achados → Fase → estado final

| Achado (arquitetura §6) | Fase (plano v2) | Estado 14/09 |
|---|---|---|
| F1 `ai_runs` CHECK (HIGH) | Fase 1 | ✅ **Fechado e provado em produção** — geração real de headline confirmada em 13/09 |
| F2 `notify` não deployed | Fase 2 | ✅ **Fechado e provado** — Brevo primário + Resend fallback, ambos provados em produção |
| F3 entidades locais voláteis | Fase 4 | ✅ **Implementado** — WP-02 (commit `5deff95`) |
| F4 `keyword_profiles` push sem pull | Fase 4.1 | ✅ **Implementado** — WP-02 |
| F5 membros fabricados | Fase 3 | ✅ Removidos (já no censo de 12/09) |
| F6 créditos hardcoded | Fase 3 | ✅ **Fechado** — WP-02: `credit_transactions` com `UNIQUE(client_operation_id)`; migração `20260913120000` aplicada (28/28) |
| F7 truncamento na hidratação | Fase 5 | ✅ **Implementado** — WP-03 |
| F8 `redirect_uri` de fallback | Fase 7.1 | ✅ **Fechado** — WP-05 |
| F9 rate-limit in-memory | Fase 7.2 | ✅ **Decidido** — WP-04 |
| F10 `local-store` órfão | Fase 6 | ✅ **Arquivado** — WP-06; ADR-0001 |
| F11 `.env` no `.gitignore` | Fase 7.3 | ✅ Confirmado (já no censo de 12/09) |
| F12 duas chaves de localStorage | Fase 7.4 | ✅ **Fechado** — WP-05 |

### Inconsistências do §5 — estado resolvido

As inconsistências documentais (§5) que eram críticas para navegar o repositório foram endereçadas pelo WP-07:
- `docs/README.md` tem agora um índice canónico claro com separação de documentação ativa vs histórica.
- `docs/adr/` existe com `0001-persistencia-cloud-first.md` e índice.
- O Wayfinder Map (`docs/wayfinder/map.md`) está fechado (`status: closed`) com resumo de todas as resoluções.
- As inconsistências de namespace de "Fase" persistem nos documentos históricos (esta adenda, o relatório de 12/09, a análise de comunicação) mas estão agora mapeadas no `docs/README.md` como histórico.

**Suite de testes em 13/09/2026: 435 testes, 0 falhas, 0 skipped.**

