# REPO_COMPARISON_AND_MERGE_PLAN.md

> Plataforma SaaS de ghostwriting / personal branding / LinkedIn.
> Projeto A: `C:\Dev\sindicate_Linkedin` · Projeto B: `C:\Dev\ghost-profile-linkedin_v1`.
> Método: nada aceite sem verificação. Classificações: verificado por execução / verificado por leitura / declarado em documentação / inferido / não encontrado / não verificado.

## TL;DR Executivo

- **Projeto-base recomendado: B.** Numa frase: só B tem núcleo completável e persistente (criar → gate → agendar → publicar; CRM que persiste) com invariantes testadas, enquanto os CTAs centrais do A (Agendar/Salvar) nada fazem e o seu CRM perde dados ao recarregar.
- **3 maiores incompatibilidades de dados:** (1) enums de CRM triplamente divergentes (UI `tier1|nurturing` vs Zod `cold|proposal` vs Prisma comentários); (2) `User.image` (A) vs `avatar` no store/UI — `visual` do score sempre degradado se só o store for setado; escala `ProfileScore.total` 0–10 vs 0–100; (3) `Subscription` legado (`free|pro|concierge`) vs `BillingRequest/PlanTier` (`free..platinum`) em B + `Subscription{pending|active}` em A sem campo `expired` funcional.
- **Risco geral:** P0 em A — cron marca `published` sem LinkedIn (falso publicado) + sorts por colunas inexistentes; P0 em B — billing/admin sem RBAC (qualquer membro aprova pedidos) + quota default 0 bloqueia contas novas.
- **5 primeiras tarefas do backlog:** TASK-01 RBAC+audit no billing/admin de B; TASK-02 corrigir falso-`published` no cron de A / idempotency key na publicação de B; TASK-03 unificar mapa de enums do CRM; TASK-04 ligar UI CRM de A às actions (ou remover actions mortas); TASK-05 gate de B como invariante partilhado + reescrever geração de A sobre ele.
- **Próximo passo recomendado:** aprovar este plano; depois `git init` em A (impeditivo atual) e abrir `audit/task-01` em B.

---

## 1. Evidence and Method

Comandos executados (Fase 0, verificado por execução em 03/09/2026, PowerShell 5.1, node v24.19.0, pnpm 11.22.0, sem Rust/Cargo — bloqueio de ambiente para Tauri local):
`npx tsc --noEmit` em A → EXIT 0 (conflita com artefacto `full_tsc_report.txt` de 17/02/2026 com 142 erros — número confirmado por contagem, conteúdo não reproduzido hoje); `npx vitest run` em A → 2 ficheiros/17 testes passam; `npx eslint .` em A → 0 erros/4 warnings; `pnpm run typecheck` em B → EXIT 0 (9 packages); `pnpm run lint` em B → 0 erros/1 warning; `pnpm run test` em B → EXIT 0, 47 ficheiros/**389 testes** (143+58+14+46+10+4+7+9+98; o "305" do `progress-log.md` está desatualizado por defeito).
Git: A **não é repositório** (impeditivo); B `master`, clean; `git ls-files` + `check-ignore` + `git log --all` confirmam que `apikey*.txt`, `*credentials*.txt`, `mcp supbase.txt`, `.env*` **nunca foram commitados** (risco local P1, não vazamento).
Não executado / não verificado: `next build`, `pnpm run build`, e2e Playwright, pgTAP, coverage, render visual 375/768/1280 (responsividade só por leitura de breakpoints: A `md:/lg:/sm:`, B 22 usos `sm:/lg:`), segredos em disco (conteúdo nunca lido).

## 2. Repository Profiles

**A — sindicate_Linkedin:** Next.js 16.1.1, React 19, TS ~5.9, Tailwind 4, shadcn/ui (~50 primitivas), Prisma 6.11 + SQLite, NextAuth v5 beta, zustand, cron Vercel `*/5`, billing manual Kz (Cloudinary). Sem git, sem CI, lockfiles mistos (`bun.lock` + `package-lock.json`, sem pnpm-lock). Forte em funil/CRM UI, billing fim-a-fim e admin; fraco em invariantes (enums em comentários, limites de plano mortos, actions de CRM nunca invocadas).
**B — ghost-profile-linkedin_v1:** monorepo pnpm (8 packages + `apps/desktop` Tauri 2/React 18/Vite 6/TS 5.7), Supabase/PostgreSQL + RLS uniforme + SQLite local cifrado, gate v0.3.0 (11 checks, 3 camadas), scheduler 60s + outbox + sync idempotente, ai-gateway com quota/rate/idempotência, CI (typecheck+lint+test+build+e2e+pgTAP+tauri). Forte em motor editorial e separação de camadas; fraco em monetização (sem enforcement) e admin (sem RBAC).

## 3. Feature Matrix

| Domínio | A (lógica) | B (lógica) | A (UI) | B (UI) | Decisão lógica | Vencedor UX |
|---|---|---|---|---|---|---|
| Perfil/Architect | Heurística+IA, escala contraditória | Maturity 0.2.0 + snapshots, testada | Ciclo completo + toasts | Architect+Progress, sem erro no Progress | KEEP_B | A |
| Ghostwriter | 3 variações + créditos, mismatches | Gate 11 checks em 3 camadas | CTAs Agendar/Salvar mortos | Gate visível + PublishDialog | MERGE | B |
| Story bank | Não existe | CRUD + least-used + idempotência | Não existe | Lista+sugestão, sem CRUD | KEEP_B | s/ comparação |
| Calendar | Cron 5min, falso-`published` P0 | Scheduler 60s + outbox/sync | Sem ecrã | Semana + agendar + publicar | MERGE | s/ comparação |
| CRM | Enums triplos, sorts inválidos, local-only | Guard 14d, sem transição/dedup | Rico mas não persiste | Simples mas persiste | MERGE | B |
| Analytics | Agregação sem writer, zeros silenciosos | Score ponderado testado, manual | 4 estados + recharts | Sem catch, SVG próprio | MERGE | A |
| Billing | Fluxo Kz completo, `expired` morto | Preços sem enforcement | Fim-a-fim + 4 estados | Sem comprovativo | KEEP_A | A |
| Admin | Users+billing, sem audit | Só billing, sem RBAC | Estados por linha | Reload silencioso | REWRITE | A |
| IA | Provedor único, sem rate-limit | Gateway quota+rate+Edge/Vault | — | — | KEEP_B | — |
| Modelo dados | Single-tenant, sem RLS | Multi-tenant + RLS + triggers | — | — | KEEP_B | — |

## 4. Business Logic Comparison

Ver Blocos 1–2. Pontos que contam para UX: CRM-A grava só em zustand (perda de dados); ApproachGuard-B nunca renderizado (ética invisível); gate-B contornado no Calendar (publica sem `PublishDialog`); falso-`published` de A corrompe confiança; `change` sempre 0 e recomendações hardcoded em Analytics-A enganam.

## 5. Data Model Comparison

A↔B: `User→workspace_members+workspaces` (parcial); `Post→content_items+versions+gate_results` (parcial); `Lead→leads` (parcial, enums incompatíveis); `Connection→contacts` (parcial); `ProfileScore→audits+maturity_snapshots` (parcial); `Analytics→post_engagements` (parcial); `Subscription/CreditTransaction→billing_requests` (parcial); Story só B. `scheduledFor` **não encontrado** em A (só `scheduledAt` — sem contradição real); `avatar` só no store/UI vs `image` no DB.

## 6. Backend Audit

Achados principais (formato [ID]):
`[F-01]` Falso `published` sem LinkedIn — P0 / A / Calendar / `src/app/api/cron/publish-scheduled/route.ts:68-75` / verificado por leitura / sem token marca publicado sem `linkedinPostId` / destrói confiança / exigir token ou `failed` + alerta / regressão: cron com conta sem token deve ficar `failed`, nunca `published`.
`[F-02]` Actions CRM nunca invocadas — P0 / A / CRM / `LeadMagnet.tsx:90-98`, grep vazio de callers / verificado por leitura / UI⊕DB desligados, enums mortos em runtime mas dívida tripla / ligar UI às actions ou remover actions / regressão: criar lead na UI deve persistir no DB.
`[F-03]` Sorts por colunas inexistentes — P0 / A / CRM / `listLeadsSchema/listConnectionsSchema` vs Prisma / verificado por leitura / erro runtime ao ordenar / alinhar schemas / regressão: listar com cada `sortBy` permitido.
`[F-04]` Limites de plano mortos — P1 / A / Billing / `auth-wrapper.ts:300,329,403` só em comentários, zero chamadas / verificado por leitura / FREE usa tudo / invocar guards / regressão: conta FREE bloqueada em `scheduling`.
`[F-05]` Billing sem RBAC/enforcement — P0 / B / Billing+Admin / `20260903000000_billing.sql:46-48`, zero matches `isAdmin|role` / verificado por leitura / qualquer membro aprova / papéis + audit / regressão: membro comum não aprova; decisão gera `AuditEvent`.
`[F-06]` Quota default 0 bloqueia novos — P1 / B / IA / `repositories.ts:83-84` + `quota.ts` / verificado por leitura / conta nova não gera / default = plano / regressão: workspace novo gera dentro do plano.
`[F-07]` Publicação sem idempotency-key/lock — P1 / B / Calendar / `scheduler.ts`, `linkedin/client.ts:64-95` / verificado por leitura / duplo ciclo duplica post / chave + lock / regressão: dois ciclos sobre o mesmo entry publicam 1x.
`[F-08]` `ai_runs.operation` 11 (SQL) vs 14 (Zod) — P2 / B / Dados / migrations vs `entities/ai` / verificado por leitura / 3 ops falham sync / alinhar / regressão: sync de `generate_headline`.
`[F-09]` Analytics sem writer + impressions nunca preenchidas — P2 / A / Analytics / `sync-post-metrics.ts:90-128` / verificado por leitura / dashboard lê zeros / preencher ou remover métricas / regressão: publicar+sync preenche impressions.
`[F-10]` Telemetria de créditos errada — P3 / A / IA / `generate-headline.ts:191-194` / verificado por leitura / `creditsUsed=headlines.length` vs custo 1 / corrigir / regressão: custo registado = custo real.
`[F-11]` Credenciais em disco — P1 local / B / Segurança / nomes via `ls-files/check-ignore` / verificado por execução / rotação se saíram da máquina / apagar do disco + vault.
`[F-12]` A sem git/CI — P0 processo / A / `fatal: not a git repository` / verificado por execução / sem rollback / `git init` + remote + CI mínima.

## 7. Frontend and UX Audit

Relatório autónomo do Bloco 3 (vereditos com evidência dos Blocos 1–2; sem opinião solta).

### 7.1 Veredito por domínio

**Perfil/Architect → vencedor A.** Ciclo completo com feedback nos 3 geradores (loading `Loader2` + erro/sucesso via toast, A `Architect.tsx:259-262,52-56,74-77` — verificado por leitura), contra B sem estado de erro no Progress (`ProgressPage.tsx:70-84` try/finally sem erro — verificado por leitura) e sem feedback de sucesso em nenhum dos dois ecrãs. B tem modelo mais rico (maturity, snapshots) e melhor a11y (`role=progressbar`), mas riqueza sem tratamento de erro perde em UX.

**Ghostwriter → vencedor B.** A ação primária do A é morta (`Agendar Post`/`Salvar Rascunho` sem `onClick`, `Ghostwriter.tsx:443-447` — verificado por leitura/grep); B exibe o gate com versão e checks (`GateResult.tsx:10-24` — verificado por leitura) e publica com confirmação explícita (`PublishDialog.tsx:101-113`). Ressalva: o Calendar do B contorna o diálogo (`CalendarPage.tsx:116-143` publica sem `PublishDialog` — verificado por leitura).

**Story bank → sem comparação possível.** A não tem o domínio (zero `Story*` em components/app — verificado). B existe (`StoriesPage.tsx:1-121`) mas sem criar/editar/apagar na UI e sem estado de erro (catch engole — verificado por leitura).

**Calendar → sem comparação possível.** A não tem ecrã (`ui/calendar.tsx` com zero imports nos módulos — verificado por grep). B é a única implementação (`CalendarPage.tsx:1-324`: semana + `datetime-local` + publicar), sem vista mês/dia e sem confirmação de sucesso além da nova linha na lista.

**CRM → vencedor B.** O CRM do A não persiste (só zustand — dados perdem-se ao recarregar; `LeadMagnet.tsx:90-98`; actions `create-lead`/`create-connection` confirmadas mortas por grep em todo o `src/` — verificado) e tem botões sem handler (Filtros, Mail/Linkedin/Calendar); o do B persiste (`store.ts:540-606`) e a mudança de estágio funciona (`LeadsPage.tsx:204-209` — verificado por leitura). Persistência supera aparência. Acessibilidade não decide aqui (ambos fracos: `Label` sem `htmlFor`).

**Analytics → vencedor A.** Quatro estados cobertos (loading `Analytics.tsx:239-242`, vazio `:385`, erro via toast `:129-133` — verificado por leitura) + tabela + gráficos recharts, contra B sem qualquer `catch` (`AnalyticsPage.tsx:112-115` — verificado por leitura) e gráficos SVG próprios. Ressalva: `change` sempre 0 (`TODO Calculate change`) e recomendações hardcoded no A enganam o utilizador.

**Billing → vencedor A.** Único fluxo fim-a-fim (planos → checkout → `paymentRef` → comprovativo Cloudinary → assinatura → cancelar, `page.tsx:277-414`, `Settings.tsx:491-558` — verificado por leitura) com os 4 estados; B não tem upload de comprovativo (não encontrado) e usa mensagem informal sem `role` (`BillingPage.tsx:147` — verificado por leitura).

**Admin → vencedor A.** Dois âmbitos (assinaturas + users) com loading, vazio, erro e spinner por linha (`Admin.tsx:257-260,261-265,327-328` — verificado por leitura); B só decide billing com reload silencioso (`AdminPage.tsx:32`) e sem erro (`:19-24` sem try/catch — verificado por leitura). Ambos sem RBAC — empate nesse critério, vitória do A na completude de estados.

### 7.2 Veredito geral de UX → B entrega melhor experiência hoje

Por contagem daria A (4–2, com 2 domínios não-comparáveis onde só B existe). Mas o peso decide, e o peso não é o número de domínios: o que conta é (a) se as ações primárias executam, (b) se os dados persistem, (c) só depois, a cobertura de estados. O loop diário do produto — criar → gate → agendar → publicar, gerir lead — é completável e persistente só em B; em A os dois CTAs centrais do Ghostwriter nada fazem e os leads evaporam ao recarregar. As 4 vitórias do A estão em domínios de suporte (feedback do Perfil, estados de Analytics/Admin) ou num fluxo isolado (Billing) — polimento sem persistência nem ação primária funcional não é UX, é maqueta. O billing do A é o ativo isolado mais valioso e deve ser migrado, mas não salva o conjunto.

### 7.3 Tabela final do Bloco 3

| Domínio | Vencedor UX | Motivo principal | Risco se for a base de produção |
|---|---|---|---|
| Perfil | A | Feedback completo (loading/erro/sucesso) | Escala 0–10 vs 0–100 contraditória confunde utilizador |
| Ghostwriter | B | Gate visível + publicar com confirmação; A tem CTAs mortos | Contorno do diálogo no Calendar publica sem confirmação |
| Story bank | s/ comparação | Só B existe (sem CRUD na UI) | Reutilização sem curadoria degrada o banco |
| Calendar | s/ comparação | Só B existe | Sem lock/chave, duplo ciclo pode duplicar publicação |
| CRM | B | Persiste e muda estágios; A perde dados ao recarregar | Sem validação de transição nem dedup |
| Analytics | A | 4 estados + tabela + recharts; B sem catch | `change` sempre 0 e dados hardcoded enganam |
| Billing | A | Único fim-a-fim com comprovativo e 4 estados | `expired` nunca setado; limites de plano mortos |
| Admin | A | 2 âmbitos com estados por linha; B reload silencioso | Nenhum tem RBAC/audit — reescrever antes de expor |

## 8. Quality and Testing Audit

A: tsc EXIT 0 hoje vs 142 erros em artefacto 17/02 (conflito registado); eslint 0e/4w; 17 testes passam; cobertura por domínio ~0 fora billing/ai-client. B: tsc 0e; lint 0e/1w; **389 testes** passam (47 ficheiros); pgTAP existe mas não executado aqui; e2e só onboarding. Conclusão: B tem rede de segurança real; A tem UI sem rede.

## 9. Security and Privacy Audit

Auth: A NextAuth v5 + `withAuth/withAdmin` inconsistentes (reject manual); B Supabase JWT + RLS uniforme, Edge valida membership. Autorização só-frontend: nenhum caso confirmado além de B-admin-sem-RBAC (é backend+frontend ausentes). Segredos: A `.env` + Cloudinary upload sem validação de URL; B chaves LinkedIn em vault (Edge), mas ficheiros `apikey*.txt` em disco (P1 local, fora do git). XSS/CSRF/SSRF/IDOR: não auditados a fundo — classificado **não verificado**, para Fase dedicada (rate-limit/CSRF existem em `lib/` de A mas sem invocação confirmada nos fluxos).

## 10. Maturity Score (0–5, evidência Blocos 1–2 + Fase 0)

A: build 3 (tsc/lint/test passam hoje, artefacto antigo contradiz) · código 2 (duplicações, dead code) · arquitetura 2 (sem workspaces) · domínio 3 (funil/billing) · UX 2 (polido nos estados, ações primárias mortas — ver critério abaixo) · a11y 2 · backend 2 · segurança 2 · multi-tenant 0 · billing 4 · IA 2 · LinkedIn 3 (publish real, UGC) · offline 0 · testes 1 · docs 2 · deploy 2 (Vercel+Caddy, sem CI) · escala 2 (hipótese) · comercial 3.
B: build 4 (typecheck/lint/389 testes EXIT 0; tauri/pgTAP só CI) · código 4 · arquitetura 4 · domínio 4 · UX 3 (núcleo funcional e persistente, estados/a11y irregulares) · a11y 3 · backend 4 · segurança 3 (RLS+Vault, RBAC ausente) · multi-tenant 4 · billing 1 · IA 4 · LinkedIn 2 (OAuth+publish, sem ingestão) · offline 3 (outbox/sync, sem lock) · testes 4 · docs 3 · deploy 3 (CI completa) · escala 3 (hipótese) · comercial 1.
Critério de ponderação da nota UX (correção da inconsistência 4–2 vs empate): vitórias por domínio contam domínios com peso igual, mas a nota agrega com peso — ação primária funcional ×2, persistência de dados ×2, cobertura de estados ×1, a11y ×1. A soma 4 vitórias do A em domínios de suporte/estados, mas perde nos dois critérios de peso máximo (CTAs do Ghostwriter mortos, CRM sem persistência); por isso a nota de A foi corrigida de 3 para **2** — manter 3 seria premiar maqueta. B soma menos vitórias mas cumpre os critérios pesados e só perde nos leves (erros engolidos, zero toast), logo mantém **3** (4 exigiria estados e a11y consistentes).
Agregados (média simples, hipótese de ponderação): A técnica 1.9 / produto 2.3 / comercial 3.0 / segurança 2.0; B técnica 3.6 / produto 3.0 / comercial 1.0 / segurança 3.0. Decisão não é por soma: B vence como base pelo núcleo persistente + invariantes; A vence como dador de billing/admin/analytics-UI.

## 11. Target Architecture

**Proposta: B como base; app web comercial nova a partir de A.** Monorepo pnpm com `packages/domain · content-engine · ai-gateway · analytics · sync · linkedin` (B, intocados salvo RBAC/quotas), mais `apps/web` (Next.js: billing/admin/analytics-UI e CRM-UI migrados de A sobre as actions reescritas contra o modelo workspace) e `apps/desktop` (Tauri, mantido). Gate de B vira invariante partilhada; billing de A vira `billing` server-side com RBAC+audit.
**Rejeitada 1 — A como base + backport de B:** velocidade inicial maior (UI pronta), mas single-tenant sem RLS, enums em comentários e 0 testes tornam o backport mais caro e inseguro; complexidade operacional igual, segurança menor.
**Rejeitada 2 — rewrite greenfield:** descarta 389 testes + RLS + gate validado e o billing funcional; custo máximo, benefício nulo a 6 meses.
Trade-offs: proposta atrasa o web paywall ~1 fase (RBAC primeiro), exige mapa de enums e `git init` em A, mas reutiliza testes e invariantes, mantém 1 modelo de dados (workspace) e 1 gateway de IA.

## 12. Keep, Merge, Rewrite, Defer, Remove

KEEP_A: fluxo billing manual Kz (+ UI), admin de users, UI de analytics. KEEP_B: maturity, gate, story bank, scheduler+outbox+sync, ai-gateway, modelo workspace+RLS, Plans como referência. MERGE: geração de posts (A sobre gate B), calendar (infra B + publish A corrigido), CRM (guard+modelos B, dados A via mapa), analytics (fórmulas B + UI A). REWRITE: admin/RBAC+audit unificados, ingestão de métricas. DEFER: pgTAP em CI local, streaming IA, gamificação SSI, variant apps. REMOVE: actions CRM mortas (ou ligar — TASK-04 decide), `Subscription` legado B, `PLAN_FEATURES` espelhado em A, modais/toasters duplos, `theme` morto em B.

## 13. Migration Map

`[MIG-01]` `User(plan,credits)` (A) → `workspaces+members+quotas` (B) · dep: TASK-01 + TASK-06 · complexa/alto · estratégia: dual-write leitura A→B + backfill · aceite: login preserva plano/créditos · rollback: flag leitura A. (Dependência dupla: TASK-01 primeiro porque o backfill precisa de papéis para atribuir owner aos users migrados — sem isso, todos entram com acesso total e repete-se o P0 F-05; TASK-06 a seguir porque os valores de quota do backfill vêm dos defaults por plano.)
`[MIG-02]` `Post` (A) → `content_items+versions+gate_results` · dep: TASK-05 · complexa/alto · re-gate de drafts no import · aceite: 100% drafts importados como `draft`, zero `approved` sem gate · rollback: tabela staging.
`[MIG-03]` `Lead/Connection` (A) → `leads/contacts` (B) · dep: TASK-03 · média/alto (enums) · mapa explícito + dedup por email/linkedinUrl · aceite: zero perdas, relatório de conflitos · rollback: staging.
`[MIG-04]` `Subscription/CreditTransaction` (A) → `billing_requests` + quotas · dep: TASK-01 · média/médio · `pending/active` mapeados, `paymentRef` preservado · aceite: reconciliação Kz exata · rollback: congelar aprovações.
`[MIG-05]` `ProfileScore` (A) → `audits+maturity_snapshots` · dep: — · baixa/baixo · snapshot inicial por user · aceite: score visível no Progress.
`[MIG-06]` Analytics históricos (A) → `post_engagements` · baixa/baixo · última-leitura-por-post · aceite: dashboards B mostram histórico.

## 14. Prioritized Roadmap

Estabilização (RBAC+audit, falso-`published`, quota default, `git init` A) → Contratos e domínio (enums, gate partilhado, idempotency) → Integração editorial (geração A sobre gate) → CRM e funil (persistência + guard visível) → Monetização (billing A em B) → Calendar e publicação (lock+chave) → UX/design system (unificar modais/toasts/confirmações, a11y) → Produção (CI web, segredos em vault, launch readiness).

## 15. Task Backlog (10 primeiras)

`[TASK-01]` RBAC + audit no billing/admin de B — Objetivo: só owner/approver aprova; decisão gera AuditEvent / Origem: `AdminPage.tsx`, `20260903000000_billing.sql` / Destino: mesmos + `audit_events` / Dep: — / Ficheiros: só esses + teste RLS / Proibido: mudar plano/quota aqui / Plano: papel em members → policy update restrita → UI esconde ações → teste neg/pos / Testes: pgTAP + vitest / Aceite: membro não aprova; decisão auditada / Risco: médio / Rollback: revert migration / Verificação: `supabase test db`, `pnpm run test`.
`[TASK-02]` Idempotência na publicação — Objetivo: 1 entry = 1 post / `scheduler.ts`, `linkedin/client.ts`, cron A / Dep: — / Ficheiros listados / Proibido: mudar UX / Plano: idempotency-key + lock + cron A sem falso-`published` / Aceite: duplo ciclo = 1 post; sem token = failed / Risco: alto / Rollback: revert / Verificação: teste duplo-ciclo.
`[TASK-03]` Mapa de enums CRM — Objetivo: tabela única UI↔Zod↔DB↔B / Dep: — / Proibido: migrar dados / Aceite: doc + validadores alinhados / Risco: baixo.
`[TASK-04]` Ligar ou remover CRM morto de A — Objetivo: UI persiste ou actions removidas / Dep: TASK-03 / Proibido: manter dual / Aceite: criar lead na UI lê-se no DB / Risco: médio.
`[TASK-05]` Gate partilhado + geração sobre ele — Objetivo: gerar só publica com gate / Dep: — / Aceite: fluxo A reprova sem gate / Risco: médio.
`[TASK-06]` Quota default por plano — Objetivo: workspace novo funciona / Dep: TASK-01 / Aceite: gera dentro do plano / Risco: baixo.
`[TASK-07]` Upload de comprovativo em B — Objetivo: paridade com A / Dep: TASK-01 / Aceite: pedido com anexo→aprovação / Risco: médio.
`[TASK-08]` Guard visível no CRM — Objetivo: ApproachGuard renderizado / Dep: — / Aceite: pedido precoce bloqueado com motivo / Risco: baixo.
`[TASK-09]` Ingestão de métricas — Objetivo: impressions reais / Dep: — / Aceite: sync preenche o que dashboard lê / Risco: médio.
`[TASK-10]` Unificar modais/toasts/confirmações — Objetivo: 1 padrão (Radix+toast+audit) / Dep: TASK-01 / Aceite: zero `confirm()` + zero modal custom / Risco: baixo.

## 16. Launch Readiness

Não pronto: RBAC (P0), falso-`published` (P0), segredos em disco (P1), A sem git/CI (P0 processo), e2e só onboarding, pgTAP não executado localmente, a11y irregular, sem testes de carga (escala = hipótese). Pronto: typecheck/lint/testes verdes, gate testado, billing-A funcional em happy-path, CI remota definida.

## 17. Open Questions

1. Preços/limites canónicos: tabela A ou `plans.ts` B? 2. Destino do desktop Tauri vs web-first comercial? 3. Token LinkedIn por workspace ou por user? 4. Multicaixa/Unitel via API ou manual permanente? 5. Janela de retenção de snapshots/audit? 6. Quem é owner inicial por workspace (migração A→B)?
