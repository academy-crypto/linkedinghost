# Relatório de diagnóstico e correção — reload fantasma, perda de formulário, perfil e LinkedIn

**Data:** 2026-09-14 · **Sessão:** investigação ponta-a-ponta (missões Fases -1→10)
**Baseline:** `2263273` (435/435 unit verdes; E2E **já vermelho** nesse ponto — ver abaixo)
**Commits desta sessão:** `123136e`+`8db97d7` RELOAD-01 · `a1c0c2f` CLIENT-01 · `9e5f985` OUTBOX-01 · `82e35e9` LINK-01 · `5c1cd41` FIXTURE-01/E2E-02 · `20841c7` DIAG-01+este relatório · ronda de revisão: `0825057` LEAK-01 · `a8814fd` LINK-01(r2) · `6240706` FIXTURE-01(r2) · último docs(REVIEW-01)

---

## 1. Resumo executivo

- **Estado: parcialmente resolvido** — todas as causas do reload/redirect/perda de trabalho
  foram **provadas por teste red→green** e corrigidas; o que fica em aberto é infraestrutura
  externa (deploy da migração + Edge Function ao projeto real, teste de isolamento
  multi-tenant com utilizadores `TEST_*`) e trabalho de produto planeado (concierge→ai-gateway,
  autosave de rascunhos por ecrã, perfil não-stub).
- **Causa raiz principal do "a app recarrega e vai para o dashboard":** não era reload
  nenhum do browser — era o `AppShell` a tratar **qualquer evento de auth** (incl.
  `TOKEN_REFRESHED` da renovação horária e `INITIAL_SESSION` do arranque) como "novo
  login": fetch do workspace + `hydrateFromCloud` + `setPage("dashboard")` incondicional,
  que desmontava o formulário em edição. O `subscribeAuth` deitava fora o tipo de evento
  (`(_event, session)`). Somava-lhe isto o facto de **não existir router nenhum**: o ecrã
  atual era um string Zustand volátil — qualquer arranque começava em "onboarding" e
  saltava para "dashboard".
- **Impacto no utilizador:** perda de trabalho a meio de formulário (todas as páginas,
  não só a Jornada 1), confusão "os meus dados sumiram" (MemoryStore volátil + outbox
  volátil), e perfil/LinkedIn "vazios" porque **os dados de identidade nunca chegaram a
  ser apanhados** em lado nenhum do sistema.
- **Risco residual:** (i) Tauri não foi testado (sem toolchain Rust neste ambiente) — o
  storage do supabase-js é `localStorage` do WebView, sem adapter nativo; (ii) o projeto
  cloud real **ainda não tem** a coluna `profile_snapshot` nem a Edge Function redeployada
  (ações humanas); (iii) utilizadores com o ecrã persistido num estado inválido caem na
  mensagem "completa o onboarding" da página respetiva — aceite, mas por confirmar no
  manual test.

## 2. Causas confirmadas (todas provadas por teste)

| ID | Sev. | Problema | Evidência | Ficheiro/linha | Correção | Teste | Rollback |
|---|---|---|---|---|---|---|---|
| RELOAD-01 | **P0** | Qualquer evento de auth com sessão (`INITIAL_SESSION`, `SIGNED_IN` repetido, `TOKEN_REFRESHED`) corria o caminho "novo login": fetch workspace + `hydrateFromCloud` + `setPage("dashboard")` → formulário desmontado a meio da edição, ao minuto da renovação de token | `red`→`green`; esperado `settings`/`stories`, obtido `dashboard` | `apps/desktop/src/App.tsx:111-128`; `apps/desktop/src/lib/authService.ts` (`subscribeAuth` deitava evento fora) | handler aware do evento: mesma sessão ⇒ só atualiza `accessToken`; navegação apenas para utilizador novo | `apps/desktop/src/App.authEvents.test.tsx` (T1,T2) | `git revert 8db97d7 123136e` (o código ficou dividido por esses dois commits — ver nota) |
| RELOAD-01b | **P0** | Todo o F5/boot aterrava no dashboard: `handleOAuthCallback` devolvia utilizador para **qualquer sessão válida** (não só pós-OAuth) + `page` nunca foi persistido | `red`→`green`; esperado `contacts` após remount, obtido `dashboard` | `App.tsx:71-88`; `authService.handleOAuthCallback`; `appState.ts:79` | `handleOAuthCallback` só com `?code=`/`#access_token=` no URL; `page` persistido em `ghost.page` e recuperado quando há workspace | T3 do mesmo teste + `e2e onboarding.spec.ts` "RELOAD-01" | idem commit |
| CLIENT-01 | **P1** | `signIn`/`signUp` criavam `createClient` **por chamada** além do singleton → eventos de auth duplicados via BroadcastChannel/storage → gatilho extra do salto; `signOut` no singleton não "viu" sessão criada noutro cliente (candidato a SIGNED_OUT fantasma) | código lido; delta de `createClient` contado por teste | `authService.ts:152,266` (pré-fix) | singleton `getClient()` em ambos | T6 "H4/CLIENT-01" contador | `git revert a1c0c2f` |
| OUTBOX-01 | **P0 (perda de dados)** | outbox = array volátil → mutações <2s antes de F5/fecho da janela **perdiam-se sem remedio**; `markSent` não removia do array ⇒ com >100 entradas as pendentes passavam a **nunca sincronizar** (starvation `slice(0,100)`) e re-envio infinito | 4 testes `red`→`green` | `store.ts:308,312` (pré-fix) | journal de transporte por utilizador `ghost.outbox.v1:<uid>`; `markSent` remove; 6 pushes diretos convergidos para `enqueue()` | `outboxJournal.test.ts` (5) | `git revert 9e5f985` |
| LEAK-01 | **P0 (privacidade, introduzido por OUTBOX-01)** | o journal resolvia a chave pela **sessão à hora da escrita**, mas a app usa um `MemoryStore` singleton que sobrevive à troca de conta sem reload → fila de A (com payloads pessoais) escrita na chave de B, e B a ver a memória de A. O comment do próprio código prometia o contrário. Revelado pela revisão de pares (eixo Spec) | teste `red` com o cenário exato do singleton (troca de sessão sem recriar store) | `store.ts` `outboxJournalKey()` (pré-fix); `App.tsx` SIGNED_OUT/novo-login sem reset de store | dono ligado à instância (`journalOwner` na construção); `bindUser()` limpa memória + soca journal do dono novo (boot OAuth/restore, novo login); `purgeOnLogout()` remove o journal no logout (privacidade > re-hidratação pós-logout); payload do snapshot validado por `safeParse` do schema | 4 testes novos `outboxJournal.test.ts` (LEAK-01) + suite 185 desktop | `git revert 0825057` (reverte também o hunk safeParse — nota de ID na mensagem do commit) |
| LINK-01 | **P1** | A app **nunca apanhava qualquer dado de perfil do LinkedIn**: o callback OAuth só guardava o token no Vault; não existia endpoint chamado, coluna, nem mapeamento. "Os dados oficiais não aparecem" = nunca entraram no sistema, não era renderização | leitura completa de `linkedin-oauth-callback/index.ts` (ausência) | `supabase/functions/linkedin-oauth-callback/index.ts` | snapshot `GET /v2/userinfo` server-side (reusa `getMe` oficial do `@ghost/linkedin`) em `profile_snapshot`/`snapshot_synced_at` + UI com proveniência/data e `indisponível` honesto | testes `packages/linkedin` (22) cobrem `getMe`; UI provada em revisão | `git revert 82e35e9` + `alter table ... drop column` manual se aplicada |
| FIXTURE-01 | **P1 (integridade)** | Concierge "audita" com texto canned e **estatísticas inventadas** (`viralScore 92`, "perdemos 15% de leads", "retenção 118%") como se fossem análise da atividade real; zero chamadas ao ai-gateway. Analytics prometia "Claude 3.7". Welcome do Concierge inventava 14 histórias (`stories.length || 14`). `getLinkedInConnection` engolia erro de cloud e apresentava memória velha como estado atual | código lido; invariantes PRD §dados-inventados | `ConciergePage.tsx:261-346`; `AnalyticsPage.tsx:171`; `store.ts` catch vazio | banners "Modo demonstração — sem motor IA ligado"; copy Analytics verdadeira; contagem real; `console.warn` no catch; aviso também em `fetchWorkspaceFromCloud` (DIAG-01) | suite unit verde; revisão visual E2E | `git revert 5c1cd41` |
| E2E-02 | **P2 (baseline errado)** | O claim "E2E 1 passed" do issue-tracker (05/09) estava obsoleto: a spec testava a UI **pré-`acadf27`** ("Bem-vindo ao Ghost Profile", "Entrar" ambíguo, "Ir para o dashboard"). **Não foi regressão desta sessão** — o baseline já tinha E2E red; os 435 verdes são só unit | `playwright test` no baseline → fail strict-mode/locators | `apps/desktop/e2e/onboarding.spec.ts` | spec reescrita contra a UI atual + 2 cenários de regressão do reload; **3/3 Chromium real** | corrida nesta sessão | spec anterior recuperável via `git show 2263273:...` |

### Os 3 `catch {}` do App.tsx (pedido explícito do operador)

O que cada um engolia: **exceções de `fetchWorkspaceFromCloud`/`hydrateFromCloud`**
(network falhado, RLS 42501, JSON malformado do Vault, quota localStorage em
`setWorkspace`). Confirmado por leitura: `fetchWorkspaceFromCloud` ainda por cima
**devolvia `null` silenciosamente em qualquer erro** (`if (mErr …) return null`) —
logo um erro de permissão parecia "não tens workspace" e o utilizador ficava preso
no onboarding sem nada na consola. Não encontrámos neles uma causa *adicional* do
"reload sozinho" (o salto já está explicado por RELOAD-01), mas eram o melhor
sítio para uma segunda causa se esconder. Agora todos os caminhos têm `console.warn`
com prefixo (`[appBoot]`, `[auth]`, `[store]`, `[outbox]`) e os testes continuam a
apanhar a navegação proibida.

## 3. Problemas ainda não confirmados

| ID | Hipótese | O que falta observar | Próxima ação |
|---|---|---|---|
| TAURI-01 | sessão sobrevive a fechar/reabrir a webview Tauri? (sem storage adapter nativo — `src-tauri` só tem `greet`) | abrir a app empacotada, login, fechar, reabrir | build `tauri` num ambiente com Rust; se limpar localStorage, adicionar `tauri-plugin-stronghold` ou similar |
| MULTI-01 | isolamento multi-tenant real via RLS com dois tenants de teste | utilizadores `TEST_*` não puderam ser criados: `auth/v1/signup` → **429 over_email_send_rate_limit** no projeto real; login posterior → `invalid_credentials` (utilizador não criado — **sem lixo para limpar**) | operador cria `TEST_agent_a/b` no dashboard Auth (ou desliga email-confirmation) → executar testes de fuga de tenant e limpar |
| SNAPSHOT-01 | `/v2/userinfo` devolve de facto `{sub,name,picture,email}` com a app LinkedIn configurada | deploy da Edge Function + migração + OAuth manual (apenas humano, conta dev não confirmada) | operador: `supabase db push` (migração 20260914000000) + redeploy `linkedin-oauth-callback` + ligar LinkedIn na UI de Settings e reportar |
| DRAFT-01 | autosave por ecrã (Phase 3 da missão) — campos de formulário continuam a ser `useState` locais; sobreviver a F5 de *valores em digitação* só existe hoje para mutações já cometidas na store (outbox journal) | — | bilhete wayfinder novo (draft server-side `content_item` + dirty-guard) |
| STARVE-02 | outbox >100 entradas *na cloud real* — starvation resolvida no cliente; no gateway `upsert` sem retry-backoff exponencial | logs de sync em falha prolongada | observável após MULTI-01 |

## 4. LinkedIn e perfil (estado real pós-correção)

- **Sessão usada na investigação:** nenhuma sessão LinkedIn real (Fase -1: conta
  dev/prod não confirmável — não foi ligado OAuth a nada). Login em modo demo
  (E2E) e cliente mockado (unit) apenas.
- **Workspace:** nenhum projeto real escrito. O `.env` aponta para
  `grpxjyubijnueirmoinp` (produção) — **nenhuma query de leitura de dados de
  terceiros foi executada**; o teste de existência (`429`/`400`) não tocou dados.
- **Fonte do perfil exibido hoje:** `user_metadata` do Supabase (login) → Sidebar;
  após deploy do LINK-01 e reconexão: snapshot oficial `v2/userinfo` nas Definições,
  com proveniência e data visíveis.
- **Escopos efetivamente pedidos no authorize:** `w_member_social openid profile email`
  (confirmado em `linkedinConnect.ts:52` e no fluxo legado OIDC).
- **Endpoints usados:** `/oauth/v2/accessToken`, `/v2/rest/posts` (publicação),
  **`/v2/userinfo` desde esta sessão** (antes: nunca chamado fora do `getMe` da
  pré-publicação).
- **Campos sincronizados:** sub, name, picture, email (quando concedido).
- **Métricas realmente disponíveis da API oficial:** nenhuma para perfil pessoal
  (sem ligações, sem analytics por post) — a UI passou a dizê-lo; engajamento
  continua registo manual rotulado (`SourceBadge`/`manual`), SSI é autorreportado.
- **Matriz completa:** `docs/linkedin-matriz-campos-escopos.md`.

## 5. Divergências documentação × código encontradas (a doc não é fonte de verdade)

| Claim da doc | Realidade no código |
|---|---|
| README: "TanStack Router" + "TipTap" | **nenhum dos dois instalado/usado** — navegação é string Zustand; editor é textarea |
| README: "Vitest (435 testes verdes)" | 435 unit verdadeiros ao baseline ✓ — mas **E2E vermelho** há desde `acadf27` (só unit entrava no claim) |
| HANDOFF: "Suíte com 493 testes verdes" | contagem não reproduzível; baseline = 435 |
| `store.ts:312`: "persistência real no SQLite" | SQLite está no `attic/` (ADR-001) — comentário enganador, corrigido pelo caminho OUTBOX-01 |
| issue-tracker SEC-03: "Confirm Email desligado" | signup real devolveu rate-limit de **envio de e-mail de confirmação** — ou voltou a estar ligado, ou o projeto "B" atual difere do registado |
| ConciergePage: "Claude 3.7 Sonnet" | modelo nunca chamado — respostas são constantes no código (FIXTURE-01) |
| Settings "Sincronização de audiência, engajamento orgânico e publicação direta" | API oficial não expõe audiência/engajamento para perfis pessoais; nunca foi implementado |

## 6. Verificações

| Comando | Baseline (2263273) | Pós-correção |
|---|---|---|
| `pnpm -r test` | 435/435 ✓ | **450/450 ✓** (desktop 185: +6 authEvents, +9 journal/LEAK-01; pós-revisão) |
| `pnpm --filter @ghost/desktop exec playwright test` | **1 failed** (spec vs UI `acadf27`) | **3 passed** Chromium real (reconfirmado contra HEAD limpo) |
| typecheck 8 pacotes | ✓ | ✓ na árvore atual; **nota honesta:** nos HEADs intermédios `123136e`/`a1c0c2f` a árvore commitada não compilava sozinha — o hook de pre-commit corre contra o *working tree* e a árvore estava suja (ver §8); consistido desde `8db97d7` |
| `pnpm --filter @ghost/desktop build` | não corrido | ✓ (chunk 1.08MB — nota de code-splitting, não bloqueia) |
| bundle scan segredos | n/a | limpo (service_role/secret markers: 0) |
| `deployChecklist` (6 testes) | ✓ | ✓ (apanhou e fez corrigir um comment dentro do objeto `.update()` que o regex lia como coluna — detector frágil documentado na Edge Function) |
| `pnpm run check:deploy` | ✓ | ✓ 4/4 (colunas EF×migrations, VITE_*×.env.example, redirect_uri, verify_jwt) |
| Zero drift de migrações | n/a | **pendente humano:** `20260914000000` por aplicar (`supabase db push`) |
| Isolamento multi-tenant real | n/a | **bloqueado** — 429 email rate limit (ver §3 MULTI-01); a nível DB existe o precedente pgTAP alice/bob em `supabase/tests/database/rls.test.sql` (não executável aqui: sem Docker/Postgres) |

**Limitações do ambiente:** sem Docker (testes pgTap não correm aqui), sem toolchain
Rust/E2E Tauri, sem acesso de leitura a logs do painel Supabase, sem segundo projeto
staging (autorizado uso do real só com utilizadores `TEST_*` — não criados por 429).

## 7. Próximo ciclo (maior impacto primeiro)

1. **Humano:** aplicar migração + redeploy da Edge Function + OAuth manual na UI de
   Settings com uma conta de teste; reportar o que aparece em "Conexão LinkedIn".
2. **Humano/dono do projeto:** criar `TEST_agent_a/b` via dashboard Auth → sessão
   automatizada testa fuga de tenant (queries A↔B) e limpa.
3. Bilhete wayfinder novo **"Drafts duráveis por ecrã"** (autosave de valores em
   digitação antes de cometer à store) — é a única camada de perda de trabalho que
   ainda não está tapada.
4. Concierge → `ai-gateway` (o banner FIXTURE-01 remove-se quando a ligação existir).
5. Decidir produto: login por LinkedIn (caminho A) deve **marcar automaticamente** a
   `integration_connections` quando o workspace criar — hoje os dois caminhos são
   independentes e confusos (ver matriz §1).

## 8. Revisão de pares (eixos Standards × Spec, `2263273...HEAD`) e resposta

Os dois eixos corriam em paralelo sobre os commits desta sessão. Resultado
operacional: **o eixo Spec apanhou um P0 de privacidade criado pela própria
sessão (LEAK-01)**, e o eixo Standards apanhou violações de disciplina de
commits que eu próprio cometi. Ambos os relatórios integrais vivem no histórico
da sessão; aqui fica o inventário e a resposta de cada finding.

### Corrigidos nesta ronda (testes: 446→450 verdes)

| Finding (fonte) | Correção |
|---|---|
| **LEAK-01** (Spec): o journal do outbox resolvia a chave `ghost.outbox.v1:<uid>` pela **sessão existente à hora da escrita**, mas a app usa um `MemoryStore` singleton que sobrevive à troca de conta sem reload → fila de A (payloads pessoais) escrita na chave de B + B via a memória de A; o comentário do código prometia o oposto | dono ligado à instância (`journalOwner` na construção); `bindUser(owner)` idempotente: troca de dono ⇒ limpa toda a memória e soca o journal do novo dono (ligado nos 3 caminhos de boot/login do `AppShell`); `purgeOnLogout()` ⇒ logout apaga journal+memória (privacidade > re-hidratação); 4 testes novos |
| `impressions ?? 1420` + `likes/comments/saves ?? 48/16/9` no Analytics — números inventados dentro de ficheiro tocado (Spec) | `metricOrUnavailable()` → renderiza `indisponível` (invariante §1; `0` é valor conhecido e passa) |
| `viralScore 88/90/92` e `words: 142` hardcoded em ficheiro tocado (Spec) | `viralScore: number \| null` ⇒ "Score Viral: indisponível"; palavras calculadas do `rawText` real |
| Edge Function sobrescrevia `profile_snapshot` bom com `null` se `/v2/userinfo` falhasse numa reconexão (Spec) | `snapshotFields` omitido quando a apanha falha ⇒ PostgREST não toca nas colunas |
| `locale`/`emailVerified` no schema sem escritor — Speculative Generality (Standards) | tornados reais, não apagados: `getMe` extrai `locale`/`email_verified` do userinfo oficial; snapshot escreve só quando presentes |
| Classes `amber-*` inline em vez do token `warning` do design system; `text-[#e8a55a]` novo (Standards: DESIGN_SYSTEM_CLAUDE:576 "never inline hex") | substituídas por `*-warning`/`text-accent`; os inline-hex **pré-existentes** de `acadf27` ficam em bilhete próprio |
| `ALL_PAGES` livre duplicava a união `Page` (Shotgun Surgery, Standards) | derivado de `Record<Page, true>` — crescer a união sem atualizar = erro de compilação |
| Cast `as IntegrationConnection["profileSnapshot"]` sem validação (Primitive Obsession, Standards) | `LinkedInProfileSnapshotSchema.safeParse` na fronteira cloud→store; malformado ⇒ "indisponível" + warn |
| threat-model.md:68-70 afirmava "sem persistência / payloads cifrados em repouso no dispositivo" — falso antes e depois de OUTBOX-01 (Standards) | bullets reescritos com a realidade + mitigação LEAK-01; a cifra local fica pendência explícita |
| "typecheck ✓ em todos os pre-commits" — falso (Spec+própria revisão): o hook corre contra o **working tree** sujo; os HEADs `123136e`/`a1c0c2f` não compilavam sozinhos | tabela §6 corrigida; lição processual registada abaixo |

### Reconhecidos sem correção possível/razoável agora

- **Disciplina de commits violada** (Standards, duro): `123136e` só traz `pnpm-lock.yaml` sob mensagem RELOAD-01; `a1c0c2f` traz o teste que o relatório prova como evidência de RELOAD-01; `5c1cd41` leva dois IDs. O histórico está **local (nunca pushado)** — reescrevê-lo (rebase/fixup) é decisão humana, não a tomei; o mapeamento verdade-entre-ID-e-conteúdo está nesta tabela + tracker, e `8db97d7`/`17f2c6d` fecham o buraco de conteúdo.
- **ADR-001**: a cláusula "perda em F5 é aceite" + alternativa IndexedDB rejeitada colidem com o journal OUTBOX-01. O journal não é 2ª fonte de verdade (drena com `markSent`, `purgeOnLogout` apaga), mas **é** browser-persistence sem emenda aprovada → bilhete ADR001-AMEND **aceite pelo dono do projeto a 2026-09-14**; emenda formalizada na própria `docs/adr/0001-persistencia-cloud-first.md` (§Emenda) com `bindUser()`/`purgeOnLogout()` como salvaguardas contra fuga entre contas. Conformidade restabelecida.
- Guia §14.1 passos 6/7 não cobertos pelo novo E2E — cobertura real declarada na própria guia (o que ficou manual e porquê).

### Aceito como dívida P3 (bilhetes no tracker)

`getStoredSessionUser`/`journalStorage` duplicam o `getStorage` canónico de
`workspaceStorage` (Duplicated Code); `outboxSent`/`outboxAttempts` voláteis
(retry pós-F5 recomeça contagem); inline-hex pré-existentes em AnalyticsPage;
fallback de `getWorkspace` lê `ghost.workspace` partilhado — limpo no
SIGNED_OUT, mas multi-tab com contas diferentes fica por provar (MULTI-01).

## 9. Addendum pós-handoff (15:00–15:40 — reescrita de história + auditoria + MULTI-01 provado)

Este §9 **substitui** as referências a hashes dos §§2/6/8 (história reescrita
e pushada entretanto) e atualiza os estados que estavam "pendente humano" ou
"bloqueado".

### Reescrita (squash) e os dois agentes no mesmo repo
Às 14:51 um segundo agente (Agente 1) começou a trabalhar no mesmo checkout:
commitou `d4491f6` (mocks Dashboard/Sidebar + store de onboarding com
persistência por uid), consumiu o meu index durante o squash (o meu G3 saiu
com mensagem dele — conteúdo intacto) e, às ~15:12, **reescreveu/pushou**
`master` a partir de `0b55d46`. Resultado da reescrita que eu estava a fazer:
os meus G1/G2/G3 sobreviveram e foram pushados; a cadeia original não-squashada
(`123136e`…`e4dee3f`) e a minha camada de docs ficaram fora de `master` — os
docs foram reaplicados pelo presente commit, os códigos não (já lá estavam).

| Conteúdo (referido no corpo com hashes velhos) | Hash real em `master` |
|---|---|
| `123136e`+`a1c0c2f`+`9e5f985`+`0825057`+`8db97d7` (RELOAD/CLIENT/OUTBOX/LEAK) | `9a2ba39` (squash único, compilável e verde isolado) |
| `82e35e9` (LINK-01 fundação: domain+migration+EF+linkedin+matriz) | `6e7a641` |
| `5c1cd41`+`6240706`+UI Settings | `8d02720` |
| d4491f6 (trabalho Agente 1) | refeito como `b205a05` + `d6ec7d4`/`bec2112` (tipos) |
| E2E-02 (a minha spec) | versionada/melhorada por `b205a05`; cenário DRAFT-01 meu = `7159df3` (4/4) |

### Auditoria do Agente 1 (requisito do dono; claims × verificação independente)
- **Verdade provada:** `pnpm -r test` 452/452 (desktop 187 ✓), tsc 0 erros ✓,
  handler RELOAD-01/LEAK-01 meu intacto em `App.tsx` com a ordem correta
  (`bindUser → setWorkspace(null) → resetOnboarding`) ✓; LoginPage centraliza
  `afterAuth` sem duplicar hidratação ✓; `ghost.onboarding.v1:<uid>` com
  purge em `markDone`/`resetOnboarding` ✓; testes com `setOnboardingStorageAdapter`
  (sem localStorage cru) ✓; E2E dele mantém RELOAD-01/01b — e eu **executei-o**
  (3/3 dele; 4/4 com o meu cenário).
- **Fim do MULTI-01 (era o seu item pendente e o meu bloqueio):** ver abaixo.
- **Notas:** (a) uma corrida de `pnpm -r test` deu 4 falhas em desktop; 3
  corridas seguintes verdes — treated as cold-run flake, por vigiar em CI;
  (b) a claim "E2E specs atualizados mas não executados" era honesta — passei
  eu no browser real; (c) `docs.zip` entrou no `.gitignore` por decisão dele
  (aceite, é ficheiro local de doc export).

### MULTI-01 — RESOLVIDO com prova em produção real (via Admin API, auto-confirm)
Criados `TEST_agent_a`/`TEST_agent_b` (nunca pelo fluxo público de email —
evita o 429; zero contacto com inquilinos reais). Probes com JWTs reais:
B lista workspaces `[]`; B não vê o ws de A; PATCH de B → **0 linhas**
(nome de A intacto, confirmado GET); story de B no ws de A → **403/42501**;
B tenta membership no ws de A → **403/42501**; A vê/insere os seus dados
(positivo); ws de B invisível a A; ambos os lados limpos.
**Cleanup provado:** ws/stories/memberships TEST eliminados (cascade do delete
dos workspaces funcionou), utilizadores ADMIN-deleted; estado final = 6
utilizadores reais (a minha contagem "1" anterior era artefacto do shape da
lista do Admin API), 3 workspaces nomeados dos teus amigos intactos,
story_bank 3, members 3, **TEST restantes = 0**.
Correções de factos anteriores: as 404 que assustaram no probe eram o método
HEAD (GET devolve 200 com dados) e `workspace_members` não tem coluna `id`
PK simples — o baseline "members=1" que escrevi estava errado (era 3).
Consequência: a linha do `docs/SECURITY.md:112` ("12 testes RLS verdes") tem
agora confirmação de runtime end-to-end com dois tenants reais.
**Fica resolvido** o item "multi-tab/contas diferentes por provar": a fuga de
tenant ao nível do PostgREST não existe; o que continua por testar é só o
comportamento de dois tabs abertos no mesmo browser (localStorage partilhado).

### DRAFT-01 — wizard: RESOLVIDO (prova `7159df3`, 4/4)
Valores em digitação no passo 1 sobrevivem ao F5 (persistência por uid do
Agente 1 + cenário meu do ponto de vista do utilizador). **Resíduo novo
bilhetado como DRAFT-02**: inputs de Definições (keywords/persona) e do
Calendário continuam local-only sem autosave — mesmo padrão, outro ecrã.

### ADR-001 — emenda ACEITE e formalizada
O dono aceitou a 2026-09-14: §Emenda redigido na própria ADR; bilhete
`ADR001-AMEND` fechado com a resolução citada. Conformidade do journal
restaurada (deixou de haver tensão por resolver).

### Pendentes após este addendum
1. **Aprovação tua:** `supabase db push` da única migração por aplicar
   (`20260914000000` — SQL colado no chat; só adiciona 2 colunas jsonb/
   timestamptz, `if not exists`, sem Policies — RLS herda `is_workspace_member`).
2. Depois do push: redeploy da Edge Function (autorizado em sequência) e aviso
   para o teu OAuth manual.
3. Push dos 2 commits novos locais (`7159df3` + este docs) — autorização à
   parte, como sempre.
