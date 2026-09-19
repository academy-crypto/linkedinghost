# HANDOFF.md — Ghost Profile · Ciclo 15/09 noite: Concierge encerrado, Media em produção, merge `fix/media` no master

**Data:** 15 de Setembro de 2026 — ciclo da tarde/noite (Concierge + Media + Landing)
**Projeto:** Ghost Profile (`apps/desktop`, `packages/*`, `supabase/*`) · Supabase `grpxjyubijnueirmoinp`
**Estado verificado nesta data:**

- **`origin/master = 171e438`** (merge `fix/media`) — local e remoto em sync. Os 9 commits
  não-enviados foram reescritos com autor `academialucitec` **sem alterar conteúdo** (árvore
  byte-idêntica `edb65de5…`, provado por hash de árvore contra `refs/backup/pre-author-rewrite`);
  o merge mantém os dois pais. Cadeia atual: `f2c2604` (docs HANDOFF 49d28d2 reautorado) →
  `bb689a8` (Media blocos 1/4/5/6) → `d72980b`+`d4b7d6e`+`154d0b1` (Concierge Blocos 1–6 + docs
  + ronda de revisão) → `b0ec233` (docs da ronda) → `aea9541` (Media blocos 2+3) → `cbd0546`
  (Landing) → `171e438` (merge). **Hashes desta linha substituem os antigos `bf3575e…`/`cf9f191`
  — aposenta-os com `merge-base --is-ancestor` antes de citar.**
- Concierge: auditoria 2026-09-15 encerrada (CONC-AUD-01 no tracker); suite completa verde na
  árvore mesclada (`pnpm -r test` exit 0 nas 8 suites; desktop 27 ficheiros; concierge 6/6).
- Media: blocos 1/4/5/6 e 2/3 no master; **3 migrações aplicadas no remoto pelo agente Media**
  (`20260915150000`/`160000`/`170000` — bucket privado `media` + `post_media`), com smoke RLS
  remoto não-destrutivo (`supabase/tests/manual/rls-smoke-remote.sql`, 12 checks) que fechou um
  buraco real das policies default do Supabase contra pastas alheias.
- LinkedIn/OAuth: LINK-01 mantém-se **pendente de teste humano** (fim do §6) — nada nesta
  sessão o verificou.
- **Por commitar:** movência de docs para `docs/` (5 ficheiros da raiz + cópias novas) e
  ficheiros soltos à espera de decisão (`apps/desktop/resumo.md`, `resend email.md`,
  `ghost-profile-01-editorial.html`).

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
5. **15/09 tarde/noite — três sessões concorrentes (regra §5.1 violada de novo, sem destruição
   desta vez):** (a) **Concierge**: plano de correção da auditoria `docs/auditoria-2026-09-15-
   modulo-concierge.md`, Blocos 0–7, code-review two-axis e respetiva ronda de correção
   (CONC-AUD-01 no tracker); (b) **Media**: `docs/auditoria-2026-09-15-modulo-media.md` →
   galeria multi-imagem por post + storage real no Supabase, em branch `fix/media` com as 3
   migrações aplicadas no remoto; (c) **Landing**: página editorial pré-login. O merge
   `fix/media → master` (fechado pela sessão Concierge, `171e438`) não teve conflitos; os pontos
   de contacto (`store.ts`, `store.test.ts`, `CalendarPage.tsx`) foram validados na árvore
   mesclada com a suite completa.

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
| **CONC-AUD-01 (Concierge, auditoria 09/15)** | **fechado com prova** | Blocos 1–6 em `d72980b`/`154d0b1`, docs Bloco 7 `d4b7d6e`/`b0ec233`; testes dedicados: concierge 6/6, dates 11/11 (invariant semana com relógio fixo a 2026-09-19), conciergeFlow 4/4, ConciergePage.test.tsx 5/5 (aprovação única RF-05, RF-06 na aprovação, agenda `draft`, numeração sem fecho obsoleto). Decisões de produto registadas no PRD §14; créditos em CONC-01 |
| **MEDIA (auditoria 09/15, blocos 1–6)** | **blocos feitos; docs/E2E próprios pendentes (bloco 7 + 0.4)** | `bb689a8`+`aea9541`; migrações `20260915{15,16,17}0000` aplicadas no remoto; smoke RLS remoto 12 checks; desktop vitest verde na árvore mesclada. **Falta prova humana**: upload browser→bucket com sessão confirmada (precisa `service_role` ou desligar verificação de email temporariamente) |
| **LANDING (página editorial pré-login)** | fechado (novo ecrã) | `cbd0546` + `LandingPage.test.tsx`; não substitui verificação E2E da app autenticada |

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
  15/09 manhã). `20260914000000` aplicada via `supabase db push --linked` (exit 0). **Ciclo Media
  (15/09 tarde) adicionou e aplicou mais 3** no mesmo projeto: `20260915150000` (placeholder
  `media.local_path`), `20260915160000` (bucket `media` privado + policies, incl. RESTRICTIVA que
  fecha o buraco das default do Supabase sobre pastas de outros workspaces), `20260915170000`
  (`post_media` com FKs cascade + RLS; sem `UNIQUE(post_id, position)` por decisão documentada —
  o flush REST do outbox não sobrevive a swaps intermédios). **Re-confirmar contagem com
  `supabase migration list --linked` no início da próxima sessão** (esperado: 32/32).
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

- **Atualizado 15/09 noite: `origin/master = 171e438`** (este ficheiro). A cadeia de 14/09
  (`6e7a641`→…→`f06a196`) continua válida e ancestral; sobre ela entraram os 9 commits do ciclo
  da tarde (Concierge → `f2c2604`…`b0ec233`, Media `bb689a8`/`aea9541`, Landing `cbd0546`, merge
  `171e438`), **reautorados para `academialucitec` e pushados**. A reescrita não alterou
  conteúdo (árvore `edb65de5…` idêntica à pré-reescrita, backup `refs/backup/pre-author-rewrite`
  = `b36499d`). Os hashes originais do ciclo (`bf3575e`, `c9d05d1`, `4ca44fe`, `6948e51`,
  `cf9f191`, `b36499d`, `49d28d2`, `e43950f`, `b380ecc`) **deixaram de ser ancestrais de
  `master`** — usar sempre os novos ao citar.
- **Suite verde na árvore mesclada (execução real desta sessão):** `pnpm -r build` 0 erros,
  typecheck desktop 0 erros, `pnpm test` exit 0 nas 8 suites (desktop 27 ficheiros; domain 143;
  concierge 6/6; content-engine 21/21; store 41 com o novo teste do outbox). O claim anterior de
  452/452 continua histórico; a contagem atual é maior (novos testes Concierge+Media+Landing).
- **Playwright NÃO foi re-corrido pós-merge** — tratar como por validar (passo 1 de §6).
- Flaky por vigiar em CI: uma única corrida de `pnpm -r test` deu 4 falhas em desktop
  (cold-start); não reproduzida em 3 repetições — **não** declarado resolvido, declarado observado.

---

# 6. PRÓXIMOS PASSOS (por ordem de dependência)

0. **Imediatamente possível (agente):** (a) commitar a movência dos docs para `docs/` (5
   ficheiros; decidir se `apps/desktop/resumo.md`, `resend email.md` e
   `ghost-profile-01-editorial.html` entram no repo ou são ignorados); (b) `playwright test`
   completo contra o master mesclado — o E2E **não** foi revalidado pós-merge nem pós-Landing;
   (c) `supabase migration list --linked` para confirmar 32/32 no remoto.
0b. **Agente Media (próximo turno dele):** Bloco 7 (docs/tracker do módulo Media) e 0.4 (guia
   de testes + `media.spec.ts`) — schema `post↔media` estável, é sequela direta do `aea9541`.
0c. **Humano (Luciano):** para a prova final browser→bucket do Media, facultar ao agente a
   chave `service_role` **ou** desligar temporariamente a verificação de email no signup —
   sem uma das duas, o upload real com sessão confirmada fica por observar (as policies de
   servidor já têm 12 checks no remoto).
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

---

# 9. LOOP DE INTEGRAÇÃO PONTA-A-PONTA E UX — PASSAGEM 1 (2026-09-18)

**Âmbito:** jornada completa do utilizador, do Onboarding ao Analytics, com uma só lente —
linguagem visível e costura entre módulos. Não substitui as auditorias técnicas de módulo
(Concierge CONC-AUD-01, Media, Faturação); achados técnicos encontrados por baixo de linguagem
confusa foram **encaminhados**, não corrigidos aqui.

**Prova de execução desta passagem:** `pnpm run build` 0 erros · `pnpm run typecheck` 0 erros nas
8 packages · `pnpm run lint` **0 erros / 79 warnings** (baseline era 80 — uma foi eliminada por
esta passagem) · `pnpm run test` **8 suites verdes, 565 testes** (desktop 29 ficheiros / 250;
domain 155; content-engine 90; analytics 21; concierge 6; sync 10; linkedin 11; ai-gateway 22).
**Playwright NÃO foi corrido**: o download do Chromium está bloqueado pela política de rede
deste ambiente (`npx playwright install chromium` → `Download failure, code=1`). Continua por
validar num ambiente com acesso ao CDN do Playwright — ver pendências.

## 9.0 Jornada real confirmada (diverge da lista assumida)

A lista de 11 módulos do briefing não bate com o código. O que `App.tsx` + `Sidebar.tsx` mostram:

1. Landing (pré-login) → 2. Login → 3. Onboarding (3 passos: conta → redação → história, termina
com primeiro rascunho gerado) → 4. Dashboard Editorial (**é aqui que vive o editor** — `DraftEditor`
+ `GateResult`; **não existe módulo "Content Engine" separado**) → 5. The Architect (auditoria de
perfil + geração) → 6. Calendário editorial → 7. Banco de Histórias → 8. Concierge → 9. Leads &
CRM Social → 10. Progresso & SSI → 11. Analytics → 12. Biblioteca de media → 13. Planos & Upgrade
→ 14. Definições → 15. Administração.

**`ContactsPage.tsx` é código morto alcançável por ninguém:** não está no `NAV` do `Sidebar`, e
`grep setPage("contacts")` devolve zero em toda a app. Só sobrevive porque o switch de render do
`App.tsx` ainda a lista. 162 linhas com vocabulário visual de uma geração anterior (`CardHeader`
simples, sem a linguagem GHOST do resto). Não foi ressuscitada nem apagada — é decisão de produto
face à `LeadsPage`, ver pendências.

## 9.1 Jornada do utilizador — estado da integração

| Módulo | Entrada | Linguagem | Saída/próximo passo | Nota geral |
|---|---|---|---|---|
| Onboarding | direta pós-login, clara | **era** `Invariante RF-01 & RF-03`, `Local-First & Offline`, `Workspace Local-First`, `Gate Editorial RF-03`, `APPROVED` | **era** um só destino (Dashboard) | corrigido; ganhou 2.ª saída para auditoria |
| Dashboard/editor | pós-onboarding, clara | **era** `RF-01 Sync Ativo`, `Clique para sincronizar com Supabase Cloud`, `ver consola`, `Cota de Tokens IA`, `GATE: APPROVED • V0.3.0`, `chk.key` em cru, rodapé em caixa-alta com `SUPABASE AUTH`/`EDGE FUNCTIONS` | 4 pontes para The Architect + 2 para Definições — o melhor módulo da app neste eixo | corrigido |
| The Architect | via Dashboard/Calendário/Concierge | **era** `(Edge Function)` ×4, `Gerar com Claude 3.7 Sonnet`, `Limpar Workspace`, 3 `e.message` em cru | ponte para Calendário ao agendar | corrigido |
| Calendário | via sidebar / Architect | **era** `IA (Edge Function)`, `Supabase Edge Functions` no rodapé de agendamento | **era fim de linha** | corrigido + ponte nova para Analytics |
| Banco de Histórias | sidebar / Progresso | 5 `e.message` em cru | ponte para The Architect | corrigido |
| Concierge | sidebar / Progresso | **era** `Gate RF-03` ×8, `RF-05`, `RF-06`, `three_acts`, `resposta canned`, `ai-gateway`, helper `errMsg` a despejar `e.message` em 7 toasts | ponte para Architect; bloqueio por créditos **era beco sem saída** | corrigido |
| Leads & CRM | sidebar | **era** `Intelligence & Conversion Engine`, 5 `e.message` em cru | sem próximo passo | linguagem corrigida; ponte pendente |
| Progresso & SSI | sidebar (nunca por CTA) | **era** `Supabase Vault`, `Algoritmo Gatekeeper RF-03`, `Semana 100% RF-03`, `snapshots`, `LoadingState "Sem conta ativa."` num caso de erro | 7 pontes de saída — o módulo mais bem costurado | corrigido |
| Analytics | só via Progresso | **era** `GROWTH & REPUTATION ENGINE`, `Conformidade do Gate RF-03`, estados em inglês em cru (`published`/`draft`) | 2 pontes | corrigido |
| Biblioteca de media | sidebar | **era** `Supabase Storage`, `journal local`, `Media Library` | isolado da jornada | corrigido |
| Planos & Upgrade | sidebar / Definições | **era** `Supabase Gateway`, tratamento formal (`Adicione`, `o seu comprovativo`) contra "tu" no resto | — | parcialmente corrigido |
| Definições | sidebar / Dashboard | **era** `Supabase Vault · Edge Enclave`, `OAuth 2.0`, `snapshot ainda não apanhado`, `/v2/userinfo`, `Supabase Edge Vault`, `Fallback estático para drafting determinístico` | ponte para Planos e recalibração | corrigido |
| Administração | sidebar | **era** `Supabase Vault Encrypted`, `Edge Enclave de Anonimização`, `self-role lock` ×2, `owner`/`approver` em inglês | — | corrigido |
| Landing | pré-login | **era** `RLS`, `Postgres`, `Supabase Auth + Vault`, `tenant`, `OAuth 2.0`, `transações idempotentes`, `Tabelas com RLS validado` | CTA para login, clara | corrigido |

## 9.2 Handoffs entre módulos

| Transição | Estado | Fricção encontrada | Corrigido nesta passagem? |
|---|---|---|---|
| Login → Onboarding | ok | — | n/a |
| Onboarding → Dashboard | com fricção | acabava com um rascunho gerado e um só botão; o passo natural (auditar o perfil) exigia descobrir o Dashboard primeiro | **sim** — 2.º botão "Auditar o meu perfil agora" → The Architect |
| Dashboard → The Architect | ok | 4 CTAs distintos, contexto passa | n/a |
| The Architect → Calendário | ok | agenda e navega, com toast de estado do gate | n/a (só o texto do toast) |
| Calendário → ? | **era quebrado** | agendar era fim de linha: nenhuma indicação de que o desempenho se vê noutro sítio | **sim** — link "Ver o desempenho das publicações já feitas" → Analytics |
| Concierge → Calendário/Architect | ok | o atalho preserva a proveniência de cada peça (cartões marcam o estado real por variação) | n/a |
| Concierge → Faturação (créditos esgotados) | **era quebrado** | toast dizia "Acede ao Faturação" — módulo que se chama "Planos & Upgrade" na navegação; o utilizador procurava um nome que não existe | **sim** — nomeia o item real do menu |
| Banco de Histórias → The Architect | ok | — | n/a |
| Progresso → tudo | ok | 7 saídas contextuais | n/a |
| Analytics → Calendário/Architect | ok | — | n/a |
| Leads → ? | com fricção | sem próximo passo depois de marcar uma abordagem como enviada | não — pendência |
| ? → Contactos | **quebrado** | módulo sem entrada nenhuma | não — decisão de produto |

## 9.3 Linguagem técnica corrigida

Glossário único novo: **`apps/desktop/src/lib/copy.ts`**. Não havia ficheiro de copy no repo —
`ProgressPage` tinha um `CRITERION_LABEL` local (critérios de maturidade, outro domínio, mantido).

| Termo técnico | Onde estava | Traduzido para | Módulos |
|---|---|---|---|
| `three_acts`, `hook_present`, `no_forbidden_cliches` (+9) | `GateResult`, Dashboard | "Estrutura em três atos", "Gancho nas primeiras linhas", "Sem clichês de LinkedIn"… (`ROTULOS_GATE`) | Onboarding, Dashboard, Architect, Calendário |
| `APPROVED` / `Gate: FAILED · v1` | `GateResult`, Dashboard, Concierge, Onboarding | "Gate editorial: Aprovado / Por rever" (`estadoGate`) | 4 |
| `published`/`draft`/`scheduled` em cru | `StatusBadge` do Analytics | "Publicado", "Rascunho", "Agendado" (`rotuloEstadoPost`) | Analytics |
| `RF-01`, `RF-03`, `RF-05`, `RF-06` | 11 ecrãs | "sessão segura", "gate editorial", removidos | Onboarding, Dashboard, Architect, Calendário, Concierge, Progresso, Analytics, Admin, Definições |
| `Supabase` / `Supabase Cloud` / `Supabase Storage` | Dashboard, Progresso, Definições, Admin, Media, Login | "a tua conta", "sincronizar agora", "guardado em segurança" | 6 |
| `Edge Function` / `Edge Enclave` / `ai-gateway` | Architect ×4, Calendário, Progresso, Admin, Concierge | "com IA" / "Anonimização antes de sair da tua conta" / "falar com a IA" | 5 |
| `Vault` | Definições, Progresso, Admin | "guardado em segurança" / "Segredos encriptados" | 3 |
| `snapshot` (identidade LinkedIn) | Definições | "dados oficiais do LinkedIn · obtidos em …" | 1 |
| `/v2/userinfo` | Definições | removido | 1 |
| `self-role lock` | Admin ×2 | "Não podes alterar o teu próprio papel de proprietário" / "(és tu)" | 1 |
| `owner` / `approver` / `workspace` | Admin, Definições | "proprietário da conta" / "aprovador" / "conta" | 2 |
| `Local-First` / `journal local` / `outbox` | Onboarding ×3, Media | "Funciona offline" / "guardado na tua conta" | 2 |
| `Fallback` / `motor determinístico offline` | Definições, Architect ×5, Calendário ×2, Progresso | "motor de reserva, sem IA" | 4 |
| `Claude 3.7 Sonnet` (modelo hardcoded no botão) | Architect | "Gerar narrativa com IA" | 1 |
| `e.message` em cru (rede/401/403/409/5xx do PostgREST) | 25 toasts em 8 módulos | `mensagemDeErro()` — frase em PT **com ação sugerida** por classe de erro | 8 |
| `Media Library` / `Admin Console` / `M3` / `GROWTH & REPUTATION ENGINE` / `Intelligence & Conversion Engine` | Sidebar, App, Analytics, Leads | "Biblioteca de media", "Administração", badge removido, "Crescimento e reputação", "Rede e conversão" | 4 |
| `RLS` / `tenant` / `Postgres` / `Vault` / `OAuth 2.0` / `transações idempotentes` | Landing: consola, métricas, secção de arquitetura, FAQ | "os dados de cada conta são invisíveis para as outras", "Dados isolados por conta", "integração oficial do LinkedIn", "Pagas o que usas, em créditos" | 1 |

## 9.4 Melhorias de fluidez aplicadas

- **Onboarding não termina num beco:** segundo CTA para a auditoria de perfil, a par do Dashboard.
- **Calendário deixou de ser fim de linha:** link para Analytics sob a confirmação de agendamento.
- **Créditos esgotados no Concierge** apontam para o nome real do módulo no menu ("Planos & Upgrade"),
  não para um "Faturação" que a navegação não tem.
- **Quatro `LoadingState` que eram na verdade erros** (`Sem workspace ativa...` em Analytics, Planos
  e Media; `Sem conta ativa.` no Progresso) passaram a `EmptyState` com a mesma frase — antes o
  utilizador ficava a olhar para um spinner que nunca ia parar.
- **Erros de rede e de sessão dizem o que fazer:** "Sem ligação ao servidor. Verifica a internet — o
  teu trabalho fica guardado e é enviado assim que voltares a ficar online." em vez de `Failed to fetch`.

## 9.5 Achados técnicos encaminhados (não corrigidos aqui)

| Achado | Para onde | Severidade |
|---|---|---|
| `ContactsPage.tsx` sem nenhuma entrada de navegação — código morto renderizável | decisão de produto: apagar ou fundir com `LeadsPage` | **alta** |
| `AdminPage` tem 8 estados/handlers declarados e nunca usados (`saveAccount`, `handleUpdateMemberRole`, `savingAccount`…) — UI prometida e não ligada | auditoria do módulo Administração | média |
| `handleUpdateMemberRole` morto + `setError("Ainda não é possível mudar o papel de um membro por aqui.")` — a funcionalidade existe no Admin mas não nas Definições | auditoria de Definições/Admin | média |
| Toasts sem ação: `ToastProvider` só aceita texto, logo nenhuma mensagem de erro pode levar um botão "Recarregar créditos" / "Tentar de novo" | melhoria de componente partilhado | média |
| `AdminPage` anuncia exportações (SOC2, logs) que não existem nesta versão | produto | baixa |

## 9.6 Pendências para a próxima passagem do loop

| Pendência | Módulo | Severidade |
|---|---|---|
| **Playwright não corrido** nesta passagem — o seletor `/APPROVED/` do `onboarding.spec.ts` foi atualizado para `/Aprovado/` mas **só validado por leitura**, não por execução | E2E | **alta** |
| Métrica da Landing diz "Migrações em produção 28/28" e "435 testes"; o §5.2 deste HANDOFF espera **32** migrações e a suite real desta passagem tem **565** testes. Números desatualizados apresentados como prova — não foram corrigidos porque a contagem de migrações precisa de `supabase migration list --linked` | Landing | **alta** |
| Tratamento misto: "tu" domina, mas Planos & Upgrade ("Adicione este pack… o seu comprovativo") e partes das Definições ("Conecte", "Adicione") tratam por você | Planos, Definições | média |
| Títulos meio ingleses que sobrevivem: `Executive OS`, `The Architect`, `Ghostwriter Pro`, `Thought Leadership`, `Tier 1/2/3` — renomear é decisão de marca, não de copy | Sidebar, Dashboard, Leads | média |
| `CRITERION_LABEL` (Progresso) e `ROTULOS_GATE` (`lib/copy.ts`) são dois sistemas de rótulos — consolidar se os domínios convergirem | Progresso | baixa |
| Leads sem próximo passo depois de "Marcar Enviada" | Leads | baixa |
| Percentagens decorativas na UI de Leads (`Tier 1 · Alta afinidade (92%)`) — números fixos apresentados como análise, o mesmo padrão que o §1 do relatório de diagnóstico apanhou | Leads | média |
| Nenhum CTA leva a Progresso nem a Biblioteca de media — só a sidebar | jornada | baixa |

## 9.7 Ficheiros alterados

| Ficheiro | Alteração | Razão |
|---|---|---|
| `apps/desktop/src/lib/copy.ts` | **novo** — `ROTULOS_GATE`, `estadoGate`, `rotuloGate`, `ROTULOS_ESTADO_POST`, `rotuloEstadoPost`, `mensagemDeErro` | glossário único; não havia sistema de copy no repo |
| `apps/desktop/src/components/GateResult.tsx` | chaves de enum e `status.toUpperCase()` → glossário | mostrava `three_acts` e `APPROVED` no ecrã final do onboarding |
| `apps/desktop/src/components/Sidebar.tsx` | `Media Library`→`Biblioteca de media`, `Admin Console`→`Administração`, badge `M3` removido | rótulos meio em inglês; badge sem significado |
| `apps/desktop/src/components/PublishDialog.tsx` | comentário `RF-05` | consistência |
| `apps/desktop/src/App.tsx` | `PAGE_TITLES` alinhados com a Sidebar | título da barra móvel divergia do menu |
| `apps/desktop/src/OnboardingPage.tsx` | 5 strings + CTA novo para The Architect | jargão + saída única |
| `apps/desktop/src/DashboardPage.tsx` | 10 strings, incl. rodapé em caixa-alta e `chk.key` | maior concentração de jargão de infra |
| `apps/desktop/src/ArchitectPage.tsx` | 18 strings, 3 erros em cru | `(Edge Function)`, nome de modelo no botão |
| `apps/desktop/src/CalendarPage.tsx` | 5 strings + ponte para Analytics | fim de linha da jornada |
| `apps/desktop/src/ConciergePage.tsx` | 13 strings + `errMsg` roteado pelo glossário | `Gate RF-03` ×8, 7 toasts com `e.message` |
| `apps/desktop/src/ProgressPage.tsx` | 14 strings, 2 erros em cru, `LoadingState`→`EmptyState` | `Supabase Vault`, spinner eterno |
| `apps/desktop/src/SettingsPage.tsx` | 17 strings, 3 erros em cru | `Edge Enclave`, `snapshot`, `/v2/userinfo` |
| `apps/desktop/src/AdminPage.tsx` | 12 strings, 2 erros em cru | `self-role lock`, `Supabase Vault Encrypted` |
| `apps/desktop/src/AnalyticsPage.tsx` | 6 strings, `StatusBadge` traduzido, `EmptyState` | estados em inglês em cru |
| `apps/desktop/src/BillingPage.tsx` | 2 strings, `EmptyState` | `Supabase Gateway`, spinner eterno |
| `apps/desktop/src/MediaPage.tsx` | 3 strings, `EmptyState` | `Supabase Storage`, `journal local` |
| `apps/desktop/src/StoriesPage.tsx` | 5 erros em cru | `e.message` do PostgREST no ecrã |
| `apps/desktop/src/LeadsPage.tsx` | 6 strings, 5 erros em cru | idem + título em inglês |
| `apps/desktop/src/LoginPage.tsx` | 3 strings | `Supabase Auth (RF-01)`, `VITE_DEMO_MODE=true` |
| `apps/desktop/src/LandingPage.tsx` | 13 strings: consola, métricas, secção de arquitetura, dois blocos de FAQ | primeiro ecrã da plataforma anunciava `RLS`, `Postgres`, `tenant` e o nome do fornecedor de infra |
| `apps/desktop/src/ConciergeArchitect.integration.test.tsx` | 2 seletores de placeholder | dependiam do texto exato alterado |
| `apps/desktop/e2e/onboarding.spec.ts` | seletor `/APPROVED/` → `/Aprovado/` | idem — **por executar** |

> **Esta passagem do loop NÃO se declara concluída.** Uma razão, registada acima: o Playwright não
> foi corrido contra o seletor E2E que esta passagem alterou (`/APPROVED/` → `/Aprovado/` em
> `onboarding.spec.ts`), porque o download do Chromium está bloqueado pela política de rede deste
> ambiente. **Primeira ação da próxima sessão:** `pnpm test:e2e` num ambiente com acesso ao CDN do
> Playwright. Nenhuma transição ficou marcada como quebrada sem pendência: `? → Contactos` está em
> §9.5 com severidade alta e decisão de produto atribuída.

> Linguagem: a varredura final por `Supabase|Postgres|RLS|Edge Function|Vault|RF-0|workspace_id|
> self-role|token expired|OAuth 2` em `apps/desktop/src/**/*.tsx`, excluindo testes e comentários,
> devolve **zero ocorrências visíveis ao utilizador** em todos os 15 módulos da jornada, Landing
> incluída. O que sobra são nomes de variáveis (`snapshots`, `hasSupabaseConfig`) e comentários de
> código — invisíveis na UI.
