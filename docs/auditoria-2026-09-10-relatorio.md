# Auditoria de 2026-09-10 — relatório por especialidade

**Objeto:** repositório `ghost-profile-linkedin_v1` (Ghost Profile LinkedIn), estado
`HEAD = 1d89129` (branch `fix/vercel-monorepo-build`, já fundida em `origin/master` no
merge `2c197bd`, PR #1).
**Método:** revisão híbrida — repositório inteiro **e** diff `master...HEAD` (13 ficheiros,
330+/10−) do ciclo `DATA-02`/`SCHEMA-01`/`DEPLOY-01`/`RLS-01`/`CI-01`, nos dois eixos do
`/code-review` (**Standards** e **Spec**), com cinco passadas de especialista.
**Autorização desta sessão:** análise + documentação. **Nenhum ficheiro de código, migração
ou workflow foi alterado; nada foi commitado.**
**Relatório executivo e plano de correção:** [`auditoria-2026-09-10-recomendacoes.md`](./auditoria-2026-09-10-recomendacoes.md);
issues registadas com ID em [`issue-tracker.md`](./issue-tracker.md) (secção final).

---

## 0. Baseline por execução (não por declaração)

Re-executado nesta data, com as ferramentas reais:

| Comando | Resultado |
|---|---|
| `pnpm --filter "./packages/**" -r build` | **exit 0** |
| `pnpm typecheck` | **exit 0** (9 pacotes) |
| `pnpm lint` | **exit 0** — 0 erros, **9 warnings** pré-existentes (unused imports) |
| `pnpm test` | **exit 0 — 423/423** (domain 143 · local-store 58 · content-engine 21 · ai-gateway 46 · analytics 10 · concierge 4 · sync 7 · linkedin 17 · desktop 117) |

Nota de ambiente: a primeira corrida falhou com `EPERM spawn` ao carregar
`vitest.config.ts` — era a fronteira de named-pipes do sandbox do agente, **não** uma
avaria do repositório; com o acesso alargado, tudo passou. Regista-se porque é o mesmo
sintoma que o `ENV-01` atribuiu a `node_modules` corrompido.

**Leitura do baseline:** a suite está verde e é bem escrita *para o que cobre*. Todos os
cinco achados críticos abaixo vivem fora do que ela cobre. Isto não é azar — é a
consequência direta de `TEST-02`.

---

## 1. Engenheiro de Qualidade de Lógica — eixo **Standards**

Critérios: conformidade com `docs/governance.md`, `SECURITY.md`, PLR §4, design system
GHOST + baseline de smells (Fowler ch.3). Violações documentadas contam como *hard*;
smells são sempre juízo.

### Issues encontradas

| # | Issue | Sev. | Classificação |
|---|---|---|---|
| 1.1 | Literal de segredo em ficheiro *tracked* (`docs/issue-tracker.md:48,54,55,57`) — viola `governance.md` §3 ("segredos nunca em … **docs**") e contradiz a promessa do próprio ciclo SEC-01 (`:51` "nenhum literal de segredo permanece") | **Crítico** | violação documentada [hard] → `SEC-04` |
| 1.2 | As 4 Edge Functions estão fora dos portões de **tipos e lint**: nenhum `tsconfig` as inclui (`apps/desktop/tsconfig.json:11`), não há `deno check`/`deno lint` na CI, e o tracker confessa-o (`:53`). Existe **um** portão parcial — `packages/ai-gateway/test/edge-function-contract.test.ts:49-58` compara `AiOperationSchema` com o mapa da função por parse de texto — mas não compara nada com a **BD**, e valida um mapa que a função nunca lê em runtime (1.10) | **Alto** | violação documentada [hard] → `TEST-02` |
| 1.3 | Zero testes de componente: dos 423, nenhum exerce UI; 15 páginas sem teste; `vite.config.ts:21` corre testes em `environment: "node"` (sem DOM) | **Alto** | violação documentada [hard] → `TEST-02` |
| 1.4 | Nome que mente e foi **propagado pelo diff recente**: a policy chama-se `workspace_members_select` mas vive na tabela `workspaces` (`20260909000000:29-31`, original em `20260101000000:84`) | Alto | *Mysterious Name* [juízo] |
| 1.5 | `store.ts:813` — `const plan = ws.persona;` com comentário "simplificado; os limites reais virão do plano ativo": confunde `PersonaType` com o conceito de plano já tipado (`PlanTier`, `store.ts:148`) e sustenta um saldo de créditos simbólico (`return 10 + totalDeducted`, `:818`) | Alto | *Mysterious Name* / *Primitive Obsession* [juízo] |
| 1.6 | Quota sem tipo de domínio: o literal `{ monthlyTokens; usedTokens }` repete-se em `store.ts:82,236,1019` e o fallback default está implementado duas vezes (`store.ts:1012-1013`, `authService.ts:340`) | Médio | *Duplicated Code* / *Primitive Obsession* [juízo] |
| 1.7 | `accessToken?: string` viaja de parâmetro em parâmetro por 4 módulos (`notifications.ts:45,86`, `publishService.ts:37`, `scheduler.ts:30,70,97,138,164`) sempre acompanhado de `workspaceId` | Médio | *Data Clumps* [juízo] |
| 1.8 | Boilerplate de CORS + leitura de `Authorization` copiado nas 4 funções (`notify:56,62` ≡ `ai-gateway:103,109` ≡ `linkedin-publish:41,47`); no `linkedin-oauth-callback` o gate **não existe** | Médio | *Duplicated Code* [juízo] → `SEC-05` |
| 1.9 | Stack documentada ≠ stack real (README:11-15) — ver eixo 2 | Médio | violação documentada [hard] → `DOC-03` |
| 1.10 | **Teste que valida código morto.** `OPERATION_PROMPT_VERSIONS` (`ai-gateway/index.ts:40-54`) é lido apenas pelo teste de contrato; o pedido real grava sempre a versão base (`prompt_version: PROMPT_VERSION`, `:232`) e monta o prompt por `if (operation === "generate_content")` (`:205-207`). O teste dá garantia de que as versões por operação são cumpridas quando nenhuma é usada | **Alto** | violação documentada [hard] → `AI-03` |

### Evidência de causa raiz — **e a sua refutação** (regista-se os dois)

A alegação inicial deste eixo era: *"o `CHECK` de `ai_runs.operation` tem 11 valores e o
domínio tem 14; as 3 operações do Architect violam a constraint"*. **É falsa.** A linhagem é
`20260831000001:11-18` (11) → `20260901000000:33-40` (11) → **`20260906000000:99-109`**, que
faz `drop constraint if exists` e repõe o CHECK com as **14** operações, incluindo
`generate_headline`, `generate_about`, `generate_hashtags` (`:108`). Nenhuma migração posterior
toca a constraint. Logo, em `HEAD` o domínio e a BD **estão alinhados** e as operações do
Architect não violam nada.

O que sobrevive disto é diferente e ainda acionável:

1. **A leitura da linhagem engana.** Duas migrações aplicadas deixam um CHECK de 11 valores
   que a terceira substitui; sem um portão que compare o domínio com a constraint **efetiva**
   (`pg_get_constraintdef`), um revisor humano — e esta auditoria — lê o estado obsoleto como
   actual. É exatamente o que o `CRM-01` corrigiu uma vez, noutro campo.
2. **O caminho de custo-sem-cobrança existe, mas por outro gatilho:** `body.operation` é
   `string` (`:130`) e só é validada a **presença** (`:136`) — não o conjunto. Uma `operation`
   arbitrária passa pelo `callProvider` (`:211`, custo real), depois o `insert` de `ai_runs`
   viola o CHECK de 14 (`:227-239`) e o `return` de 500 (`:240-242`) acontece **antes** do
   incremento de quota (`:247-251`). Repetível até ao rate-limit de 10/min. Ver `AI-01`
   reclassificado em 3.4.

### Recomendações
Itens 1-4 da tabela P0 em `docs/auditoria-2026-09-10-recomendacoes.md` (job `deno check` +
tipos gerados + teste de paridade de enums), renomeação da policy por `alter policy …
rename`, tipo `Quota` em `@ghost/domain` com `Quota.fromRow()`, `SessionContext`,
módulo `_shared/` nas funções.

### Status da documentação relacionada
`docs/governance.md` §3 é a norma violada em 1.1 — **actualizado** nesta sessão com a lista
de ações vencidas. `docs/issue-tracker.md` — **redigido** (SEC-04) e reaberto.

---

## 2. Engenheiro de Front-end

### Issues encontradas

| # | Issue | Sev. |
|---|---|---|
| 2.1 | **A app não tem router.** Navegação = campo `page` em zustand (`appState.ts:37,95`; `App.tsx:43,61,112`). Consequências: sem deep-link, sem partilha de rascunho, o botão "voltar" do browser não faz nada, e o refresh devolve sempre o mesmo ecrã. `@tanstack/react-router` está declarado e **não é importado** — o rewrite SPA do `vercel.json` (`/(.*)→/index.html`) existe para um router que não existe | **Alto** → `NAV-01` |
| 2.2 | **Erros de arranque engolidos.** `authService.ts:35-39` lança em URL inválida (o guard do DEPLOY-01), mas `App.tsx:77-79` e `:105-107` têm `catch { }` vazios sobre `fetchWorkspaceFromCloud` → o utilizador fica no onboarding sem mensagem nem retry, e o erro mais provável de um deploy mal configurado é invisível | **Alto** |
| 2.3 | **Acessibilidade de diálogos é desigual.** `PublishDialog.tsx:72-76` tem `role="dialog"`, `aria-modal="true"`, `aria-label` e Escape ✓. Os outros três modais — `SettingsPage.tsx:423`, `StoriesPage.tsx:273` e `:397` — são overlays `fixed inset-0 z-50` **sem** `role`/`aria-modal`/Escape. Em nenhum dos quatro há focus trap ou devolução de foco ao gatilho | **Alto** |
| 2.4 | `MemoryStore` em memória + sync sem pull → **perda de dados ao refresh** (ver `SYNC-03`, eixo 3 — é o achado mais grave do repo e nasce aqui) | **Crítico** |
| 2.5 | Editor é `<textarea>` (`DraftEditor.tsx:74`): sem preview do formato LinkedIn, sem contagem de caracteres no sítio onde ele é limite duro do produto | Médio |
| 2.6 | `@tanstack/react-query` montado (`main.tsx:21`) com **zero** `useQuery` → cada página tem loaders ad-hoc em `useEffect` com cache/retry próprios | Médio |
| 2.7 | Modo demo vs dados reais: `VITE_DEMO_MODE` + `syncService.ts:26-30` (cópia de `supabaseConfig` sem validação) → risco de o utilizador crer que publicou. Há `SourceBadge`, mas não é garantia em todos os ecrãs | Médio → `DEPLOY-02` |
| 2.8 | `App.tsx:52` impõe a classe `dark` em JS → flash de tema claro no arranque web (`index.html` não tem `class="dark"`; tem `lang="pt-BR"` ✓) | Baixo |
| 2.9 | Higiene: 9 unused imports (6 em `ProgressPage.tsx:2`), `_t` em `appState.ts:100`, `plan` em `store.ts:813` | Baixo |

### Verificação do design system GHOST

| Regra | Ocorrências no `src` | Veredicto |
|---|---|---|
| Sem azul LinkedIn (`#0077b5`, `#0a66c2`, `#70b5f9`, `#004182`) | **0** | ✓ UI-01 confirmado por grep independente |
| Sem sombras (`shadow-*`, `box-shadow`, `drop-shadow`) | **0** | ✓ UI-02 confirmado |
| `radius: 0` | 2 × `rounded-full` (`AdminPage.tsx:168` badge, `LoginPage.tsx:134` spinner) | ⚠ exceções assumidas em UI-03 sem decisão escrita → `UI-04` |
| Tokens de cor | `bg-surface`/`text-on-surface`/`primary` usados de forma consistente | ✓ |

### Stack real vs README (todas as linhas ⚠ do README corrigidas nesta sessão)

| README afirmava | Real (medido) |
|---|---|
| Roteamento: TanStack Router | 0 imports; `setPage` em zustand |
| Estado: TanStack Query + Zustand | Zustand ✓; Query só com provider, 0 hooks |
| UI: Tailwind + shadcn/ui | Tailwind + componente próprio (`ui.tsx:5` diz "Sem shadcn/ui") |
| Editor: TipTap | `<textarea>`; TipTap não está instalado |
| Desktop: Tauri 2.x | `src-tauri/` + job na CI, mas 0 `@tauri-apps/api` no renderer → SPA web na prática |
| Backend: Supabase (…, **Storage**, Realtime) | Storage não configurado (`config.toml:120` comentado); Realtime sem uso |
| Cache local: SQLite com outbox | `packages/local-store` **não** é dependência da app |

### Recomendações
Escolher router **ou** assumir navegação por estado e removê-lo (não deixar as duas
coisas a meio); substituir os `catch {}` por estado `authError` + toast acionável;
extrair um `<Modal>` com `role`/`aria-modal`/Escape/focus-trap e usá-lo nos 4 sítios;
mover `dark` para `index.html`; jsdom + Testing Library para 1 teste de render por página.

### Status da documentação relacionada
`docs/frontend-modules.md` e `docs/handoff_ghost_design_system.md` **não foram revistos
linha a linha** nesta sessão (foram usados como fonte das regras). O README foi corrigido.

---

## 3. Engenheiro de Back-end

### Issues encontradas

| # | Issue | Sev. |
|---|---|---|
| 3.1 | **`SYNC-03` — a app não persiste e não recupera.** `MemoryStore` é o store de produção; `packages/local-store` (SQLite cifrado + outbox, 18 ficheiros, 58 testes) **não está nas dependências** de `apps/desktop`; os comentários prometem que a persistência "é feita pelo lado Rust/Tauri" (`store.ts:41,218`) mas o renderer não importa API Tauri nenhuma; e não existe um único `.from(…).select()` de entidades no cliente — o único pull é a linha do workspace (`authService.ts:324-341`). Refresh = dados perdidos | **Crítico** |
| 3.2 | **`QUOTA-01` — o cliente escreve a própria quota.** `store.ts:315-316` mete `aiQuotaMonthlyTokens`/`aiQuotaUsedTokens` no payload do outbox; `gateway.ts:39-44` faz `upsert(…, onConflict:"id", ignoreDuplicates:false)` com o JWT do utilizador; `workspace_owner_update` (`20260101000000:98-102`) não restringe colunas; e o `ai-gateway` lê exatamente essas colunas para decidir se serve (`:154-163`) e escreve-as com `service_role` (`:248-251`). Um replay da entrada de outbox zera o contador legítimo; um cliente alterado infla o tecto. A migração do ciclo admite-o: `20260908000000:26-27` | **Crítico** |
| 3.3 | **`LINK-01` — OAuth LinkedIn inexecutável contra o schema do repo.** O callback escreve `token_expires_at` (`:105`), coluna que **não existe em nenhuma migração** (a base tem `expires_at` — `20260107000000:138`; `20260831000000:8-10` acrescenta `oauth_state`/`code_verifier` mas nunca `token_expires_at`) → update falha **depois** de o token já ter ido para o Vault. E ninguém no repo faz `insert` em `integration_connections`, logo o lookup do callback (`:61-69`) não tem com que casar. Corolário: `expires_at` nunca é escrito, e a "falha fechada" de expiração do `linkedin-publish:83` é inerte | **Crítico** |
| 3.4 | **`AI-01` (reclassificado) — `operation` não validada contra o enum → custo sem cobrança.** A versão original desta linha dizia que as operações do Architect violavam o CHECK: **falso**, `20260906000000:99-109` já alinhara as 14 (ver §1). O bug real: `body.operation` é `string` (`ai-gateway/index.ts:130`) com validação de **presença** apenas (`:136`) → um valor fora do conjunto chama o provedor (`:211`, custo real), o `insert` de `ai_runs` viola o CHECK (`:227-239`) e o `return` de 500 (`:240-242`) ocorre **antes** do incremento de quota (`:247-251`). Repetível até ao rate-limit de 10/min; e qualquer operação futura adicionada ao domínio sem migração volta a cair aqui | **Alto** |
| 3.5 | **`AI-02` — quota não é mensal e não é atómica.** Não existe reset de período nem `quota_period` em nenhuma migração; o incremento é read-modify-write; o índice de idempotência não é único (`20260107000000:108-109`) | Alto |
| 3.6 | **`SYNC-04` — outbox do local-store com stubs.** `repositories.ts:195` enfileira `{ id }`, `:224` `{ id, action:"register_use" }` (coluna inexistente), `:870-873` `{ id, status }`; o `SyncEngine.send` (`sync.ts:73-76`) trata o payload como linha completa → NOT NULL/PGRST204 perpétuo. Os testes do motor usam payloads completos e nunca apanham isto | Alto (latente até 3.1) |
| 3.7 | **`RBAC-02` — o fix RLS-01 ficou assimétrico.** O select passou a `is_workspace_member(id) or owner_id = auth.uid()` (`20260909000000:30-35`) mas o update mantém o `and` (`20260101000000:98-102`); como `owner_or_self_delete_member` (`:124-134`) permite ao dono auto-remover a membership, há estado em que o dono vê e nunca mais edita. O comentário "todo o dono é membro pelo trigger" não cobre esse caso | Médio |
| 3.8 | **`SYNC-05` — starvation do outbox.** `runOnce(limit=100)` lê sempre as 100 entradas mais antigas, sem cap de tentativas nem *dead-letter* → uma entrada venenosa bloqueia a fila para sempre | Médio |
| 3.9 | **`CONTENT-01` — o gate não sincroniza.** `content_gate_result` está mapeado (`map.ts:13`) mas nunca é enfileirado, enquanto o trigger RF-03 exige gate aprovado na cloud para `ready/approved/scheduled/published` | Médio |
| 3.10 | **`DATA-03` — campos do domínio sem coluna**: `workspace_members.id`/`updated_at` (PK composta, sem `updated_at`), `billing_requests.receiptUrl`/`receiptStoragePath`; `contact.tier` 1..3 vs DB 1..5; `lastDMAt` → `last_d_m_at` pelo `camelToSnake` (`map.ts:27`) — armadilha adormecida, mesma família de `selfReportedSSI` | Médio |
| 3.11 | **`AI-03` — teste de contrato sobre código morto.** `OPERATION_PROMPT_VERSIONS` (`ai-gateway/index.ts:40-54`) não é lido por nenhum caminho de pedido: o runtime grava sempre a versão base (`prompt_version: PROMPT_VERSION`, `:232`) e escolhe o prompt com um `if` de uma operação (`:205-207`). O `edge-function-contract.test.ts:49-58` abona, portanto, por um versionamento por operação que não acontece; o nome do primeiro caso diz ainda "11 operações" quando o schema tem 14 | Alto |

### Matriz domínio ↔ schema (resumo; completo no relatório do especialista)

Alinhadas ✓: `contacts.priority` (pós-CRM-01), `leads`, `calendar_entries`,
`story_bank_items`, `maturity_snapshots` (com projeção snake explícita em `store.ts:1128-1139`).
Divergentes: as 10 linhas acima.

### Matriz de cobertura do outbox

| Entidade | `MemoryStore` (app real) | `local-store` (não ligado) |
|---|---|---|
| `workspace` | push ✓ — **mas com quota, indevido (3.2)** | push ✓ |
| `story_bank_item`, `content_item`, `lead`, `calendar_entry`, `maturity_snapshot` | push ✓ payload completo | push ✗ stub (3.6) |
| `contact` | sem push (CRM-01 adiou) | — |
| `media_item`, `billing_request` | sem push (MEDIA-01) | enfileira stub ✗ inconsistente com "adiado" |
| `integration_connection` | **excluído por segurança** ✓ (server-managed) | — |
| `ai_run`, `audit_event`, `subscription` | server-side ✓ | — |

### Achados no diff recente `[DIFF]`
`20260908000000` é aditivo e idempotente ✓, defaults coerentes com `workspace.ts` ✓ — mas
criou o vetor 3.2. `20260909000000` é idempotente ✓ e sem asserção pgTAP nova. A renomeação
para `20260906500000` mantém a ordem lexicográfica correta em relação a `20260907000000` ✓,
mas o ficheiro **não é idempotente** (`add column` sem `if not exists`) — só é seguro porque
o SCHEMA-01 resolveu com um `db reset` **destrutivo** em produção, sem backup.
`authService.cloud.test.ts` prova a **leitura** da quota; nada prova a escrita.

### Não verificável neste ambiente
Comportamento real de PostgREST/RLS (42501/PGRST204), `supabase db reset`, deploy, runtime
Deno, estado atual de produção pós-reset. **Isto limita o valor de qualquer "resolvido" que
dependa de produção** — ver eixo 6.

---

## 4. Engenheiro de Segurança

### Issues encontradas

| # | Issue | Sev. | Vector / pré-condição |
|---|---|---|---|
| 4.1 | Credencial de teste no **histórico publicado** (`ceb2f92`, `4406966`, `e5397c1`; removida do working tree em `bc88b87`) e, até esta sessão, **em claro na documentação** (`issue-tracker.md:48,54,55,57`). Rotação **vencida** face a `governance.md` §3 | **Crítico** | repo público + leitura de histórico |
| 4.2 | `QUOTA-01` (ver 3.2) — controlo de abuso escrito pelo próprio controlado | **Crítico** | cliente alterado ou replay de outbox; rate-limit do gateway é *in-memory* por instância Deno (`ai-gateway:57-65`), logo não fecha o abuso |
| 4.3 | `linkedin-oauth-callback` corre só com `SUPABASE_SERVICE_ROLE_KEY!` (`:18,23`) e **não valida a sessão de quem chama**, apesar de o invariante na linha 13 o declarar ("RF-01: o state é por utilizador autenticado"). Guarda real = conhecer um `oauth_state` vivo. Agrava com `linkedinConnect.ts:39`, que deriva o `redirectUri` de `window.location.origin` sem allowlist | **Alto** → `SEC-05` | state roubável/força fraca → token do atacante ligado a workspace alheia |
| 4.4 | `get_vault_secret` = `limit 1` **sem `ORDER BY`** (`20260901000000:58-61`) sobre segredos nomeados por `linkedin_token_<ws>`; reconexões criam duplicados → publicar pode usar token velho/revogado | Médio | não-determinismo |
| 4.5 | CORS `Access-Control-Allow-Origin: *` nas 4 funções (`ai-gateway:102`, `notify:55`, `linkedin-publish:40`, `linkedin-oauth-callback:26`); `notify` sem rate limit (auto-spam de email); `RESEND_FROM` com default hardcoded (`notify:23`) | Médio/Baixo | — |
| 4.6 | Sessão + workspace persistidos em `localStorage` **sem cifra** (`appState.ts:56,67,86,101`), em contradição com o "SQLite cifrado" de `packages/local-store` | Médio | XSS físico/shared machine |
| 4.7 | `.github/workflows/ci.yml` **sem bloco `permissions:`** → `GITHUB_TOKEN` herda a política do repo; gitleaks com `fetch-depth: 0` ✓ mas não cobre a classe "palavra-passe literal", PII, nem defaults | Médio | — |
| 4.8 | Bucket de Storage não versionado (`config.toml:120` comentado) → `media_items` sem destino; `authorUrn` aceite sem validação (`linkedin-publish:100`) | Baixo | LinkedIn rejeita mismatch |

### O que está **bem** (verificado, não assumido)
22 tabelas, **todas** com RLS ativo; **zero** `using (true)` e zero `to public`; funções
`security definer` com `set search_path` fixo; `execute` revogado a `anon`/`authenticated` e
re-grantado a `service_role` (`20260901000000:66-68`); IDOR sobre `workspaceId` coberto por
`is_workspace_member` + RLS (`ai-gateway:146-151`); erros do provedor genericizados
(`:213-215`); **zero** padrões de XSS no renderer (`dangerouslySetInnerHTML`, `innerHTML`,
`eval`, `new Function` = 0 ocorrências); a fixture JWT de `authService.test.ts:52` é
sintética (payload não contém o project ref) → **não** é fuga; o project ref em
`config.toml`/docs é identificador público, não credencial.

### Matriz de autorização server-side (síntese)

| Operação | Defesa real | Falha |
|---|---|---|
| Select de `workspaces` | `is_workspace_member(id) or owner_id = auth.uid()` | fechada (mas o `or` é **mais permissivo** que o alegado no comentário `:23`) |
| Update de `workspaces` | owner + membership, **sem restrição de colunas** | **aberta para `ai_quota_*`** (4.2) |
| Update de `billing_requests` | `is_workspace_approver` como policy (`20260906000000:11-32`) | fechada ✓ |
| Edge Functions | JWT validado dentro da função em 3 de 4 | **aberta** no `linkedin-oauth-callback` (4.3) |
| Vault | RPC `security definer`, `execute` só `service_role` | fechada, mas não-determinística (4.4) |

### Recomendações
Rotação imediata (4.1) antes de qualquer outro trabalho de segurança; `revoke update` das
colunas de quota + retirar o campo do payload (4.2); `auth.getUser` + binding por utilizador
+ TTL no state + allowlist de redirect (4.3); `order by created_at desc` no `get_vault_secret`
(4.4); allowlist de origens no CORS e rate limit no `notify` (4.5); `permissions:` mínimo na
CI (4.7).

### Status da documentação relacionada
`security-reports/*.md` (13 ficheiros) descrevem o snapshot de **2026-09-01** — `SEC-04`
prova que a deriva já começou; não devem ser lidos como estado actual. `SECURITY.md:8` tem
email placeholder (`…@example.com`) — bloqueante para um repo com URL público.
`docs/threat-model.md` não foi re-avaliado contra os achados novos (fica por rever).

---

## 5. Engenheiro de Documentação

### Issues encontradas

| # | Issue | Tipo | Sev. |
|---|---|---|---|
| 5.1 | README: stack falsa em 5 linhas (router/Query/TipTap/shadcn/SQLite) e "Fases 0-6 Concluída" sem distinguir "em código" de "validado" | errado | Alto → **corrigido** |
| 5.2 | `docs/supabase-setup.md`: 7 migrações (são 24), 2 Edge Functions (são 4), 12 testes pgTAP (são 30 asserções), caminho `C:\Users\malj\App\…` (é `C:\Dev\…`), `project_id` descrito como placeholder quando já é o ref real, "100% escrito e testado" | errado/incompleto | Alto → **reescrito** |
| 5.3 | Nenhuma documentação de deploy web/env/Edge Functions, apesar de existir produção Vercel | em falta | Alto → **criado `docs/deploy.md`** |
| 5.4 | `docs/governance.md` afirmava "Nenhuma página pública; app desktop" | errado | Alto → **corrigido** |
| 5.5 | `docs/issue-tracker.md` com literal de segredo | errado | Crítico → **redigido** |
| 5.6 | Resumo de encerramento do tracker parado em "420/420" e pendência humana nº5 ("bug adjacente por abrir") já resolvida como DATA-02 | desactualizado | Médio → **corrigido com re-verificação** |
| 5.7 | `.env.example` lista `VITE_SUPABASE_PUBLISHABLE_KEY` que ninguém lê e **omite** `VITE_LINKEDIN_CLIENT_ID` que `linkedinConnect.ts:30` lê | incompleto | Médio → **por corrigir** (config, fora da autorização) |
| 5.8 | Duplicados sem canónico: PRD raiz vs `docs/ghost-profile-linkedin-prd-v2.md` vs `docs/PRD-Motor-Ghost-Profile-v1.2.md`; `SECURITY.md` raiz vs `docs/SECURITY.md`; README raiz vs `docs/README.md`; PLR raiz vs `docs/`; roadmap vs `-v0.2` | duplicado | Médio → **por decidir** |
| 5.9 | `relatorio de problema.md` é a fonte declarada do loop (`issue-tracker.md:5`) mas **não está versionada** → um clone fresco perde o spec. ⚠ **Correcção a esta linha:** a recomendação original ("versionar") estava perigosa — o ficheiro leva o literal de credencial do `SEC-04` na linha 13. Ordem: rotação → redacção → versionar | em falta (com condicionante de segurança) | Alto → `HYG-01` |
| 5.10 | Higiene de árvore: `_lixo_modulos/` (dezenas de milhares de ficheiros) não está no `.gitignore`; a linha `.env*` por commitar **sobrepõe-se** ao `!.env.example` da linha 19 (mais tarde ganha); `supabase.zip` e `$USERPROFILE\supabase\` por apagar | errado | Médio → `HYG-01` |
| 5.11 | `docs/governance.md:13,22,23` com `DESCONHECIDO` (proprietário, próxima revisão, desativação) — auto-declarado bloqueante | incompleto | Médio (não preenchível por esta sessão) |
| 5.12 | `dev:web` e `dev:desktop` são o mesmo comando (`package.json:9-10`) | enganoso | Baixo → **corrigido no README** |

### Matriz de estado da documentação

| Ficheiro | Estado após esta sessão |
|---|---|
| `README.md` | **actualizado** (stack, fases, `.env`, comandos, índice de docs) |
| `docs/deploy.md` | **novo** |
| `docs/supabase-setup.md` | **reescrito** |
| `docs/governance.md` | **actualizado** (inventário, ações vencidas, data de revisão) |
| `docs/issue-tracker.md` | **actualizado** (redacção SEC-04, +24 issues da auditoria, correções DATA-02/SCHEMA-01/DEPLOY-01, re-verificação 423/423) |
| `docs/auditoria-2026-09-10-{relatorio,recomendacoes}.md` | **novos** |
| `SECURITY.md`, `docs/SECURITY.md`, `docs/README.md`, PRD/PLR duplicados | por consolidar (5.8) |
| `docs/threat-model.md`, `security-reports/*`, `progress-log.md`, `frontend-modules.md`, `guia-de-testes.md`, planos e handoffs | **não revistos linha a linha** nesta sessão |

---

## 6. Eixo **Spec** — o diff faz o que foi pedido?

(Comparação `master...HEAD` contra `relatorio de problema.md`, `docs/issue-tracker.md`,
PLR §4, PRD:103.)

### (a) Pedidos ausentes ou parciais
- **CI-01 é configuração, não prova.** O diff só acrescenta o passo de build
  (`ci.yml:107-108`); a promessa "`E2E deve ficar verde`" (`issue-tracker.md:376`) não é
  verificável daqui. O pgTAP verde vem do registo de CI (`:370`), não de execução local. **Agrava com `E2E-02`** (verificado nesta mesma auditoria):
  `playwright.config.ts:30-36` força `VITE_DEMO_MODE=true` e o spec faz login fictício
  (`onboarding.spec.ts:14-15`), pelo que o "E2E verde" — local ou na CI — nunca exerceu Auth,
  PostgREST, `SyncEngine` nem `ai-gateway`; o passo "Sincronizar" do spec (`:54-56`) é
  respondido pelo `DemoGateway` (`syncService.ts:9-17`), que marca tudo como enviado sem
  enviar nada.
- **RLS-01 não fecha o SYNC-01 que dizia fechar.** O pedido (`:130`) era "insert com
  `owner_id`, trigger de membro, `fetchWorkspaceFromCloud` **numa máquina nova**";
  o que foi validado (`:361`) é REST bruto upsert/returning. A `:362` declara "fica feita"
  → **parcial**.
- **SCHEMA-01 não capturou o que pediu** (`:333`: campos OAuth não versionados): a linhagem
  do repo continua sem o que as funções esperam (ver 3.3).
- **Sem teste pgTAP positivo E negativo** da policy nova — exigido por PLR:63;
  `rls.test.sql:52-64` só isola workspace alheia.
- Intactos: refresh de token, MEDIA-01, IDEM-01, METRICS-01, TEST-01, "SSI nas Definições
  (R20)", deploy das Edge Functions, quota por plano (TASK-06).

### (b) Scope creep
- **Deploy web/Vercel** (`vercel.json`, `.vercelignore`): o `relatorio de problema.md` não
  pede SPA; o produto é Tauri (PLR:8). Tem ID próprio (DEPLOY-01), mas não foi pedido.
- **Validação de env** (`4134745`) muda o contrato de `supabaseConfig()` (de `null` para
  `throw`) dentro de um ciclo de deploy — muda comportamento de arranque sem requisito.
- **DATA-02** (ID de *leitura*) levou a **escrita** do outbox (`store.ts:315-316`) — foi
  exatamente o que abriu `QUOTA-01`.
- **`.gitignore` com linhas por commitar e sem ID** (`.env*`), que sobrepõem a negação
  `!.env.example`.
- 3 commits de re-trigger sem alterações (`b3cdfc3`, `e23bc22`, `f9d5262`) — legítimos como
  `chore(DEPLOY-01)`, mas sem registo da intenção; `191f3ad` usa `docs(tracker)` em vez de
  `docs(DATA-02)` no scope.

### (c) Implementado mas errado
- `20260909000000:23` alega "igual ou mais estrito"; um `or` é **estritamente maior**.
  Não vaza fora do workspace, mas torna a visibilidade permanente para `owner_id` mesmo
  removida a membership, e o update ficou de fora → 3.7.
- Quota escrita pelo cliente → 3.2 (viola PRD:103 e a "fronteira server-side" de
  `issue-tracker.md:8`; contradiz o comentário `store.ts:365` "voice/quota são locais").
- **Fallback legado inatingível**: `authService.ts:327` pede as duas colunas; se não
  existissem, o PostgREST **erra** a query (não devolve linha sem chave), logo o
  `?? DEFAULT` nunca é exercido — e `authService.cloud.test.ts:117-128` testa o mock, não o
  requisito.
- **Testes que provam forma**: `store.test.ts:37-38` asserciona
  `payload.aiQuotaMonthlyTokens === ws.aiQuotaMonthlyTokens` (tautologia).

### Conformidade com as regras do PLR

| Commit | ID | Um só ID? | Nota |
|---|---|---|---|
| `35b2f04` | DATA-02 | ✓ | mas inclui mudança de contrato de sync (b) |
| `191f3ad` | — | ⚠ | scope `tracker` em vez do ID |
| `50d2c71`, `6b0af24`, `d0efb8c`, `3d16666` | SCHEMA-01 | ✓ | |
| `17b7275`, `c08bc87` | DEPLOY-01 | ✓ | `17b7275` mistura `.gitignore` + `vercel.json` |
| `b3cdfc3`, `e23bc22`, `f9d5262` | DEPLOY-01 | ✓ | vazios (re-trigger) |
| `4134745`, `d9e8ed6` | DEPLOY-01 | ✓ | código de cliente em ciclo de deploy |
| `eba91c7`, `110da40` | RLS-01 | ✓ | |
| `8faa79c`, `7049584`, `1d89129` | CI-01 | ✓ | `7049584` corrompeu o tracker (mojibake PS5.1, `:373`) |

**"Nunca declarar testes aprovados sem execução real":** cumprido nos ciclos locais
(a re-execução independente bateu com o declarado e até melhorou: 420 → 423). O problema
não é desonestidade — é que **"verde" significa "a suite que exclui as Edge Functions
passa"**, e isso está escrito no tracker (`:53`) sem que alguém o tenha marcado como risco.

---

## 7. Controlo de qualidade desta auditoria (o que foi rejeitado ou corrigido)

Registado porque é parte do resultado:

1. **Falso positivo rejeitado — mojibake no código.** Uma passada inicial com `Get-Content`
   sugeriu que `store.ts`/`authService.test.ts` estariam com UTF-8 duplo. Verificação com
   `git grep` sobre os *bytes* e leitura UTF-8: **os ficheiros estão limpos**; o artefacto
   era da consola. O único incidente real de mojibake foi no `docs/issue-tracker.md` de
   `7049584` e já está resolvido. *(Prevenção: `.gitattributes` não declara encoding;
   ler/escrever UTF-8 explícito em PS5.1.)*
2. **Falso positivo rejeitado — "23/23 vs 24 migrações é um erro".** As linhas
   `issue-tracker.md:343-346` são registo **histórico** de 2026-09-06, quando existiam 23.
   Não foram "corrigidas"; foi acrescentada uma nota a explicar a contagem actual (24, desde
   `20260909000000`).
3. **Alegação do Front-end parcialmente refutada.** "Diálogos sem `role`/`aria-modal`/Escape"
   é falso para o `PublishDialog.tsx:72-76` (tem os três). O achado correcto, e mais estreito,
   é: 3 dos 4 modais não têm semântica de diálogo e **nenhum** tem focus trap.
4. **Erro desta sessão corrigido antes de publicar.** Os docs novos citavam a porta 3080
   como porta da app; as portas reais são 1420 (dev) e 4173 (e2e) — o `config.toml` é que
   tem 3080, o que é em si um bug novo (`DEPLOY-04`).
5. **Limites de delegação.** As sessões de sub-agente abortaram repetidamente por
   instabilidade de ambiente; os eixos Front-end e Segurança foram completados pelo
   supervisor com as mesmas bitolas de evidência, e os relatórios de Back-end, Standards,
   Documentação e Spec chegaram e foram auditados item a item acima.
6. **REFUTAÇÃO DO ACHADO MAIS GRAVE DESTA SESSÃO — `AI-01`.** Um agente de continuidade
   (contexto novo, sem esta conversa) foi incumbido de *tentar refutar* os cinco achados que
   eu classificara de críticos, e refutou um: `20260906000000:99-109` repõe o CHECK com as 14 operações, sendo posterior às
   duas migrações de 11 valores que eu citara. O supervisor confirmou por leitura directa da
   migração e da ordem lexicográfica do directório; **e o operador confirmou contra o Postgres
   de produção** no mesmo dia, lendo a constraint efetiva via `pg_get_constraintdef` — as 14
   operações estão lá, com `20260906000000:99-109` aplicada em 24/24 (Local = Remote). O achado foi **reclassificado de Crítico
   para Alto** e reescrito (3.4); a "causa raiz" do eixo 1 passou a descrever o que realmente
   sobrevive — a linhagem engana quem a lê e não há portão contra a constraint **efetiva**.
   Lição de método: **uma alegação lida de migrações intermédias não é verificada**; tinha de
   ter lido a última que toca a constraint.
7. **Dois erros de contagem corrigidos:** a secção final do tracker lista **21** IDs (o
   handoff e as recomendações diziam 19) — contagem final **24** após os dois IDs abertos pela
   validação de continuidade (`AI-03`, `E2E-02`): 4 Críticos, 8 Altos, 12 Médios/Baixos;
   `packages/local-store` tem **20** ficheiros
   *tracked* (o relatório dizia 18).
8. **Contradição de segurança criada por esta sessão e ainda não resolvida:**
   `relatorio de problema.md:13` (ficheiro **não versionado**) contém o literal de credencial
   que o `SEC-04` acabou de remover da documentação. A recomendação `HYG-01`/5.9 mandava
   "versionar esse ficheiro" — **teria re-publicado o segredo**. As recomendações foram
   corrigidas para exigir redacção **antes** de qualquer versionamento. É o único achado desta
   auditoria que criava risco se fosse executado à letra.

---

## 8. Veredicto

O repositório está **disciplinado no processo** (registos de ciclo honestos, IDs por commit,
confirmação por execução, autocrítica documentada) e **verde na suite local**. Mas os quatro
achados críticos partilham uma causa: **as fronteiras entre as três camadas não são
verificadas por nada** — `domain` ↔ `migrations` ↔ `functions`. `LINK-01` é o mesmo tipo de
erro que `CRM-01` já tinha corrigido uma vez; `QUOTA-01` nasceu de um payload de sync que
ninguém comparou com a política de update; `SYNC-03` é uma promessa de arquitetura
(`local-first`) que ficou por ligar enquanto tudo o que a rodeia passava testes.

E há um quinto sintoma da mesma ausência, agora demonstrado **contra esta auditoria**: o
`AI-01` que classifiquei como Crítico era falso, porque li a constraint em duas migrações
intermédias e não na que a repôs (`20260906000000:99-109`). Sem um portão que afirme o estado
efetivo do schema, nem um revisor humano nem um agente conseguem saber qual das três
definições da constraint é a actual — ver §7.6.

Por isso a recomendação nº 1 não é "corrigir os bugs": é **fechar o portão** (`TEST-02`),
porque sem ele a próxima iteração — e a próxima revisão — volta a produzir exatamente esta
lista, incluindo os erros dela.

**Não deployar as Edge Functions nem validar `PUB-01`/`SEC-02` como fechados** antes dos
itens P0. A rotação da credencial (`SEC-01`/`SEC-04`) é a única ação que não deve esperar
por nenhuma decisão de engenharia.
