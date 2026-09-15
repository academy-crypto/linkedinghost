# HANDOFF.md — Ghost Profile · Do Wayfinder à produção: diagnóstico de reload, isolamento RLS provado, LINK-01 aplicado

**Data:** 15 de Setembro de 2026 (substitui a versão de 13/09; o ciclo Wayfinder WP-01→WP-09
continua encerrado e documentado — este ficheiro traz o estado **verificado** do que aconteceu depois)
**Projeto:** Ghost Profile (`apps/desktop`, `packages/*`, `supabase/*`) · Supabase `grpxjyubijnueirmoinp`
**Estado verificado nesta data:**

- Migração `20260914000000_linkedin_profile_snapshot` **aplicada e verificada no remoto** (29/29, drift zero).
- `linkedin-oauth-callback` **redeployada: v12 ACTIVE, updated 2026-09-15 10:36:52 UTC**.
- Commits `7159df3` (DRAFT-01 E2E) e `f06a196` (docs+auditoria+MULTI-01) **em `origin/master`**.
- Suite **pós-push: 452/452 unit** (desktop 187) · **E2E 4/4 Chromium real**.
- **MULTI-01 FECHADO com prova em produção** (dois tenants reais via Admin API, zero resíduo).
- **Emenda à ADR-0001 aceite e formalizada** (journal como cache de recuperação temporária).
- Pendente humano: teste manual de sanidade do OAuth LinkedIn (instruções no fim do §6).

---

# 0. PRINCÍPIO CENTRAL (inalterado — e reforçado por esta sessão)

> **Nada se declara fechado sem prova de runtime. "Está no código" não fecha nada.
> E nenhuma citação `file:line`/hash é válida sem re-verificação contra o `HEAD` atual.**

Esta sessão proveu as duas faces do princípio: um relatório anterior dizia "E2E verde" contra
uma UI que já não existia (baseline `2263273` tinha E2E **vermelho**), e um claim de threat-model
("sem persistência no browser") estava falso desde que o cloud-first removeu o storage nativo.
A Regra 8 foi reforçada por um caso novo: **história reescrita aposenta hashes** — os §§2/6/8 do
relatório de diagnóstico citam commits (`123136e`…`0825057`) que deixaram de estar em `master`
após a squash; o mapeamento antigo→novo está no §9 do relatório. Nunca citar hash antigo como
prova sem `git merge-base --is-ancestor`.

---

# 1. CONTEXTO DO QUE ACONTECEU DESDE 13/09

1. **Sessão de diagnóstico ponta-a-ponta (14/09):** causas do "a app recarrega e vai para o
   dashboard", perda de formulário em F5, dados de perfil LinkedIn que nunca foram apanhados, e
   números inventados apresentados como análise. Relatório completo com prova red→green por ID:
   `docs/relatorio-diagnostico-reload-2026-09-14.md` (§§1–9).
2. **Code-review de dois eixos** apanhou uma regressão de privacidade criada pela própria sessão
   (LEAK-01) — fechada com `bindUser()`/`purgeOnLogout()`.
3. **Segundo agente no mesmo checkout (14/09, 14:51–15:38):** ver §5.1 — incidente operacional,
   com regra nova no Protocolo.
4. **15/09:** aplicação em produção da migração LINK-01 + redeploy da function OAuth + push dos
   commits pendentes + este HANDOFF reescrito contra estado verificado.

---

# 2. FICHEIROS A LER AO INICIAR NOVA SESSÃO (ordem)

1. **Este HANDOFF** e `docs/relatorio-diagnostico-reload-2026-09-14.md` — §§8 e 9 em especial
   (resposta ao code-review; auditoria do Agente 1; prova MULTI-01; mapeamento de hashes).
2. `docs/adr/0001-persistencia-cloud-first.md` — inclui a **§Emenda (2026-09-14)**, aceite pelo
   dono: journal do outbox = cache de recuperação temporária no browser, `bindUser()` +
   `purgeOnLogout()` como salvaguardas formais contra fuga entre contas; "perda em F5 é aceite"
   restringe-se a **estado não-cometido**. Triangulo perda/plaintext/ADR documentado lá.
3. `docs/issue-tracker.md` — ciclo "2026-09-14" com todos os IDs, estados reais e a fila de
   bilhetes abertos (LINK-01 de verificação manual, PROFILE-01, CONC-01, WS-MULTI-01,
   CODE-SPLIT-01, REVIEW-P3, DRAFT-02).
4. `docs/relatorio-agente-1-trabalho-concluido-2026-09-14.md` — handoff do outro agente
   (MOCK-01 + onboarding persistido por uid); auditado, claims confirmados (relatório §9).
5. `docs/linkedin-matriz-campos-escopos.md` — o que a API oficial expõe ou não (matriz
   campo×scope×endpoint; linhas ⚠ ainda por confirmar no portal LinkedIn — tarefa humana).
6. `docs/wayfinder/map.md` + bilhetes WP-01…WP-09 — **encerrados a 13/09**, contexto histórico.
7. Código dos pontos quentes: `apps/desktop/src/lib/store.ts` (journal LEAK-01, `bindUser`,
   `safeParse` do snapshot), `apps/desktop/src/App.tsx` (handler de auth events; ordem
   `bindUser → setWorkspace(null) → resetOnboarding`), `apps/desktop/src/stores/onboarding.ts`
   (`ghost.onboarding.v1:<uid>`), `apps/desktop/src/lib/authService.ts`.
8. `supabase/functions/linkedin-oauth-callback/index.ts` — nota interna: o detector de colunas
   do `check:deploy` lê o literal dentro de `.update({...})` — nada de comentários com padrão
   `XX-01:` nem `const` entre `.from()` e o fim do objeto.

---

# 3. DECISÕES E FECHOS DESTES DOIS DIAS (cada um com prova, não intenção)

| ID | Estado | Prova |
|---|---|---|
| RELOAD-01 (+b) | fechado | `App.authEvents.test.tsx` (6) + cenários F5 na spec E2E; cadeia em master: `9a2ba39` |
| CLIENT-01 | fechado | singleton `getClient()`; contador no teste T6 |
| OUTBOX-01 + **ADR-001 Emenda** | fechado, **conforme ADR emendada** | `outboxJournal.test.ts` (9); ADR §Emenda aceite 14/09 pelo dono |
| LEAK-01 | fechado | dono ligado à instância + `bindUser`/`purgeOnLogout`; 4 testes red→green |
| LINK-01 | código aplicado e **em produção** | migração `20260914000000` aplicada 15/09 (colunas `jsonb`/`timestamptz` verificadas via `information_schema`; 3 policies inalteradas; 3 CHECKs intactos; registada em `supabase_migrations.schema_migrations`); function **v12** deployada |
| FIXTURE-01 / MOCK-01 | fechado (dois autores) | `indisponível`/tokens/null-scores; auditoria Agente 1 no relatório §9 |
| E2E-02 | fechado | spec atual contra UI real; **4/4 Chromium executado hoje** em `f06a196` |
| DIAG-01 | fechado | zero `catch {}` silenciosos; `[auth]`/`[appBoot]` distinguem erro vs ausência |
| **MULTI-01** | **fechado com prova em produção** | ver §4 |
| **DRAFT-01 (wizard)** | **fechado com prova** | persistência por uid (`b205a05`, Agente 1) + cenário E2E `7159df3`: preencher 2 campos do passo 1 → F5 → texto exato de volta; 4/4 |
| **DRAFT-02 (Definições/Calendário)** | **ABERTO — zero trabalho começado** | autosave de inputs fora do wizard; bilhete no tracker. Não foi implementado; não declarar fechado |

---

# 4. MULTI-01 — PROVA DE ISOLAMENTO MULTI-TENANT (produção real, 14/09 ~15:30)

Dois utilizadores reais temporários (`TEST_agent_a/b`) criados via **Admin API com
auto-confirm** (o fluxo público de signup dava 429 de rate-limit de email; nunca se tocou em
inquilinos reais). Probes com JWTs reais de cada lado:

| Probe (B contra dados de A) | Resultado |
|---|---|
| `GET workspaces` (lista e filtro por id do ws de A) | `200 []` — invisibilidade |
| `PATCH workspaces` do ws de A | 0 linhas alteradas; nome de A confirmado intacto por GET |
| `INSERT story_bank_items` no ws de A | **403 / sqlstate 42501** (RLS) |
| `INSERT workspace_members` no ws de A (tentativa de escalada) | **403 / 42501** |
| Controlo positivo: A insere/lê no próprio tenant | 201 / visível |
| Invisibilidade inversa (A → ws recém-criado por B) | `[]` |

**Limpeza verificada a zero resíduo:** workspaces de teste apagados (cascade levou members e
stories), utilizadores eliminados via Admin API; contagens finais iguais ao baseline (workspaces 3,
stories 3, members 3, **TEST restantes 0**). Nota de arquivo corrigida: o projeto tem **6
utilizadores reais** (a leitura "1" anterior era artefacto do shape da resposta do Admin API) e
`workspace_members` **não tem coluna `id`** (PK composta). O claim de `docs/SECURITY.md:112`
("12 testes RLS verdes") tem agora confirmação end-to-end em runtime.

**O que continua por provar:** multi-tab no mesmo browser com contas diferentes (localStorage
partilhado — `ghost.workspace` é chave fixa por desenho WP-05; mitigado ao nível da app com
purge no logout, não ao nível do storage).

---

# 5. ESTADO REAL DO DEPLOY (confirmado por comando, 15/09 ~11:30 UTC)

## 5.1 Incidente de concorrência entre dois agentes no mesmo checkout (lição operacional)

Entre 14:51 e 15:38 de 14/09, dois agentes trabalharam **simultaneamente no mesmo diretório de
trabalho**. Consequências reais observadas: (a) um `git commit` dum agente **consumiu o índice
staged do outro** (um commit saiu com mensagem de um e conteúdo do outro); (b) o Agente 1
reescreveu e **pushou** `master` a meio da reescrita de história que o Agente 2 estava a fazer,
aposentando hashes citados em documentação; (c) hooks de pre-commit falhavam intermitemente por
validarem working trees sujos alheios. Os dois agentes coordenaram-se sem destruir código, mas
foi sorte operacional, não processo.

> **REGRA NOVA: um agente = um worktree (`git worktree add`) ou um checkout isolado. Nunca dois
> agentes a partilhar índice/HEAD no mesmo diretório. Antes de qualquer push: `git fetch` +
> comparar `origin/master` com a última observação. Hashes citados em docs só valem enquanto são
> ancestrais de `master` (`git merge-base --is-ancestor`).**

## 5.2 Migrações e schema

- **29/29 migrações do repo aplicadas no remoto, drift zero** (`supabase migration list --linked`,
  15/09). `20260914000000` aplicada hoje via `supabase db push --linked` (exit 0).
- Verificação direta pós-push: `profile_snapshot jsonb` e `snapshot_synced_at timestamptz`, ambos
  nullable, presentes em `public.integration_connections`; **3 policies** (insert/select/update,
  nenhuma nova — herança confirmada); **3 CHECKs** intactos (provider/status/token_ref).
- Nota de ferramenta: sondar PostgREST com **HEAD devolve 404 mesmo com tabela viva** — usar GET.

## 5.3 Edge Functions (versões reais lidas de `supabase functions list`, 15/09)

| Function | Versão | Atualizada (UTC) |
|---|---|---|
| `linkedin-oauth-callback` | **12** | 2026-09-15 10:36:52 (redeploy LINK-01) |
| `ai-gateway` | 9 | 2026-09-12 13:11:00 (HANDOFF antigo dizia v5 — desatualizado) |
| `linkedin-publish` | 7 | 2026-09-12 13:07:36 |
| `notify` | 6 | 2026-09-13 13:18:55 |

## 5.4 Git e suítes

- `origin/master = f06a196`; cadeia da sessão de diagnóstico: `6e7a641`→`9a2ba39`→`8d02720`→
  `b205a05`→`d6ec7d4`→`bec2112`→`554529e`→`7159df3`→`f06a196` (squash; cada commit da cadeia
  foi validado isoladamente com `pnpm -r test` verde antes do push).
- **Pós-push, execução real:** `pnpm -r test` **452/452** (domain 143, desktop 187, ai-gateway 55,
  linkedin 22, content-engine 21, analytics 10, sync 10, concierge 4) · `playwright test` **4/4**.
- Validação por commit da cadeia: `6e7a641` e `9a2ba39` (meus, da reconstrução da squash) foram
  corridos isoladamente com `pnpm -r test` verde. Os commits do Agente 1 (`8d02720`, `b205a05`,
  `d6ec7d4`, `bec2112`) **não** foram re-validados commit-a-commit — a cadeia completa está verde
  no HEAD atual, mas não posso jurar por cada passo intermédio.
- Flaky por vigiar em CI: uma única corrida de `pnpm -r test` deu 4 falhas em desktop
  (cold-start); não reproduzida em 3 repetições — **não** declarado resolvido, declarado observado.

---

# 6. PRÓXIMOS PASSOS (por ordem de dependência)

1. **Humano, agora possível — teste de sanidade OAuth LinkedIn** (não se testa por script; o
   redeploy v12 está feito): na UI de Definições, ligar LinkedIn com uma conta de teste, concluir
   o consentimento, e confirmar que a secção "Conexão LinkedIn" mostra sub/nome/foto/email com
   **proveniência e data de apanha**. Reportar o que aparecer — é a verificação final do LINK-01
   (código em produção, comportamento nunca observado end-to-end até hoje).
2. **DRAFT-02** (autosave em Definições e Calendário) — **aberto, sem trabalho começado**;
   precisa de nova autorização explícita para implementar.
3. **Humano no portal LinkedIn:** confirmar as linhas ⚠ da matriz
   `docs/linkedin-matriz-campos-escopos.md` (campos/scope efetivos na app real).
4. **Humano:** revogação da chave antiga da Groq em `console.groq.com/keys` (fora do alcance do
   agente mesmo com MCP — regra antiga mantida).
5. Fila de produto no tracker: PROFILE-01 (tabela de perfil + hidratação do snapshot),
   CONC-01 (concierge→ai-gateway), WS-MULTI-01 (`.limit(1)` sem `order()`), CODE-SPLIT-01,
   REVIEW-P3 (dedup de storage helpers, inline-hex antigos), multi-tab isolado (depende de teste).
6. CI: observar o flaky de cold-start §5.4 antes de confiar em "vermelho = regressão".

---

# 7. PROTOCOLO PARA NOVA SESSÃO

1. Ler este HANDOFF e o relatório de diagnóstico §§8–9.
2. **Confirmar este §5 contra o remoto antes de confiar nele** (a Regra 8 aplica-se ao próprio
   HANDOFF): `supabase migration list --linked`, `supabase functions list`, `git log origin/master`.
3. Se houver outro agente em ação neste repo: **parar e combinar worktrees** (§5.1) — um agente
   por diretório de trabalho, sempre.
4. Testes primeiro: `pnpm -r test` + `playwright test`; qualquer falha vira ticket próprio com
   causa raiz antes de correção.
5. Toda a ação com efeito de produção (deploy, `db push`, `secrets set`, OAuth real,
   **push de história**) exige autorização explícita do operador — mesmo com credencial técnica
   disponível. Reescrever história **pushada** é linha vermelha que nem a autorização genérica
   cobre.
6. Estados em docs só se mudam com evidência do comando, colada na própria linha.

---

# 8. REGRAS DE OURO (herdadas + novas)

1. Prova de runtime antes de "fechado" — sempre. (MULTI-01: só fechou com os 403/`[]` da produção.)
2. Decisão de produto não se infere, pergunta-se. (ADR-001: a emenda foi pedida, não assumida.)
3. Ações com efeito externo são humanas. (Groq continua pendente de clique humano.)
4. Mensagem de commit descreve o que o commit contém — não o que se pretendia. (A squash
   `9a2ba39` declara abertamente os 4 IDs que contém e porquê.)
5. Um bilhete fecha com o que se encontrou, mesmo pior que a hipótese. (LEAK-01 foi criado por
   esta casa e fechado por esta casa, documentado como tal.)
6. **Nova 15/09: um agente = um worktree.** Índice git partilhado é terreno de corrida; a
   colisão de 14/09 consumiu um commit e aposentou hashes em tempo real.
7. **Nova 15/09: hashes envelhecem.** Depois de qualquer reescrita de história, re-validar com
   `merge-base --is-ancestor` toda e qualquer citação de commit em docs.
