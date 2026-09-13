# HANDOFF.md — Ghost Profile · Resíduo F1–F12 (Wayfinder)

**Data:** 12 de Setembro de 2026
**Estado:** 8 dos 9 bilhetes do mapa fechados (decisões tomadas); execução em curso —
`ai-gateway` e `linkedin-publish` já redeployados com o código real, falta confirmar os
testes de aceite antes de fechar o WP-01 de vez e escrever o WP-07
**Projeto:** Ghost Profile (`apps/desktop`, `packages/*`, `supabase/*`)
**Mercado/produto:** ghostwriting LinkedIn pro mercado angolano

---

# 0. PRINCÍPIO CENTRAL

> **Nada se declara fechado sem prova de runtime. "Está no código" não fecha nada.**

Esta sessão inteira nasceu de um problema documental: um relatório de arquitetura descreveu
como corrigidos achados que na verdade só existiam no repositório, não em produção — e as
citações `file:line` desse relatório nem pertenciam à árvore de código certa. O `map.md` e os
bilhetes que se seguiram existem pra não repetir esse erro. Qualquer sessão nova que continue
este trabalho tem de manter essa disciplina: verificar antes de escrever "resolvido".

---

# 1. CONTEXTO DO PRODUTO

Ghost Profile é uma app de ghostwriting para LinkedIn, desktop (Electron/Tauri) + web, com
backend Supabase (Postgres + RLS + Vault + 4 Edge Functions Deno) e um monorepo de pacotes
`@ghost/*` (`domain`, `content-engine`, `ai-gateway`, `analytics`, `concierge`, `linkedin`,
`sync`, `local-store`). O projeto Supabase real é `grpxjyubijnueirmoinp` (`ghost_profile_linkedin`,
região `eu-west-2`).

O trabalho desta sessão não foi escrever código diretamente — foi conduzir um mapa de decisões
(convenção "wayfinder", ver `docs/wayfinder/README.md`) que resolveu o resíduo de uma auditoria
de arquitetura anterior (F1 a F12), e depois acompanhar a execução real feita por um agente com
MCP do Supabase ligado ao projeto.

---

# 2. FICHEIROS A LER AO INICIAR NOVA SESSÃO (ordem sugerida)

1. `docs/wayfinder/map.md` — o mapa, com a secção `Decisions so far` atualizada com as linhas
   desta sessão (ver §4 abaixo — confirmar que todas entraram).
2. `docs/wayfinder/README.md` — convenção do tracker local-markdown.
3. `docs/wayfinder/tickets/WP-01-provar-producao-f1-f2.md` até `WP-09-diagnostico-403-workspace-member.md`
   — todos fechados nesta sessão, cada um com secção `## Answer`. **Ler o WP-01 com atenção
   especial**, é o único cujo fecho ainda depende de testes que talvez não tenham acontecido
   antes desta sessão terminar (ver §5).
4. `docs/adr/0001-persistencia-cloud-first.md` — a única ADR real do repo, decide cloud-first
   e o destino do `local-store`.
5. `docs/relatorio-estado-ghost-profile-v2-2026-09-12.md` — o censo que originou os bilhetes;
   histórico, não fonte de verdade sobre o estado atual (o próprio WP-07, ainda por escrever,
   é quem vai reconciliar isto).
6. `docs/arquitetura-analise-integracoes-2026-09.md` e
   `docs/plano-implementacao-faseado-ghost-profile-v2.md` — **desatualizados em vários pontos**
   confirmados nesta sessão (ex: a arquitetura elogia a eliminação de duplicação via JSR — isso
   nunca foi verdade em produção até este redeploy; o plano v2 tinha uma ordem sugerida que
   contradizia o `blocked_by` dos próprios bilhetes). Não tratar como verdade sem checar contra
   os bilhetes fechados.
7. `supabase/functions/ai-gateway/index.ts`, `packages/ai-gateway/src/index.deno.ts`,
   `packages/ai-gateway/src/prompts.ts` — o ponto de entrada Deno novo, criado nesta sessão.
8. `supabase/functions/linkedin-publish/index.ts`, `packages/linkedin/src/index.deno.ts`.
9. `tsconfig.base.json` — ganhou `"allowImportingTsExtensions": true` nesta sessão.

---

# 3. O QUE FOI DECIDIDO NESTA SESSÃO (resumo dos 9 bilhetes)

| Bilhete | Decisão |
|---|---|
| WP-06 | Cloud-first. `local-store` arquivado (mover pra `attic/`). ADR-001 registada. |
| WP-02 | Sincronizam: `keyword_profiles` (corrigir pull), `billing_request`, `credit_transaction`, `media_item`, `reference_document`, `subscription`, `post_engagement`, `audit_event`. Ficam locais por desenho: `story_suggestion`, `content_gate_result`. `integration_connection` (escrita) fica fora do outbox genérico por desenho de segurança (guarda CSRF/replay própria). Três entidades (`credit_transaction`, `post_engagement`, `reference_document`) precisam de mapeamento novo em `map.ts` antes de sincronizar. |
| WP-03 | Detectar e avisar truncamento (não paginar), até haver sinal real de workspace passando de 1000 linhas. |
| WP-04 | Aceitar a quota de BD como guarda real; rate-limit in-memory é só UX, não segurança. Comentário no código deve refletir isso. |
| WP-05 | `redirect_uri` falha às claras sem `VITE_SUPABASE_URL` (mesmo padrão do erro de `client_id`). Chave canónica de workspace no localStorage é `ghost.workspace` (`appState.ts`); `ghost_current_workspace` migra e sai. |
| WP-01 | Migração `20260912000000` **aplicada e verificada** (14 operações no CHECK, 27/27 migrações, drift zero). `ai-gateway` e `linkedin-publish` estavam a correr código de 15+ dias atrás, sem nenhum import `jsr:@ghost`. **Redeploy feito nesta sessão** (ver §5) — falta confirmar os testes de aceite finais. |
| WP-08 | Nenhum pacote `@ghost/*` foi publicado de verdade no JSR (404 no registo público). Decisão: abandonar JSR como canal, usar import relativo direto a `packages/`. `check:deploy` deve ganhar checagem contra `jsr:@ghost`. |
| WP-09 | Causa raiz do 403 "não és membro do workspace": código deployado antigo criava o cliente Supabase com a `anon key`, `auth.uid()` ficava `NULL`. Corrigido no código atual (cliente com Bearer JWT do usuário). Resolve junto com o redeploy, sem ticket de correção próprio. |

**Ainda aberto:** só o **WP-07** (reconciliar arquitetura, plano v2, issue-tracker e commits com
o código de hoje) — é o último bilhete, e **não deve ser escrito antes dos testes do §5
passarem**, pra não repetir o erro de declarar "fechado" antes de provado.

---

# 4. LINHAS QUE PRECISAM ESTAR NO `map.md` (`Decisions so far`)

Confirmar que todas estas entraram, na ordem em que os bilhetes fecharam:

```
- WP-06 (12/09): cloud-first, local-store arquivado em attic/. Ver ADR-001. Desbloqueia WP-02.
- WP-02 (12/09): sync para keyword_profiles/billing_request/credit_transaction/media_item/
  reference_document/subscription/post_engagement/audit_event; local-por-desenho só
  story_suggestion e content_gate_result; integration_connection escreve fora do outbox por
  desenho de segurança. Desbloqueia WP-03.
- WP-04 (12/09): aceita quota de BD como guarda real, rate-limit in-memory vira só UX. Sem ADR.
- WP-05 (12/09): redirect_uri falha às claras sem VITE_SUPABASE_URL; ghost.workspace vira a
  chave canónica, ghost_current_workspace migra e sai. Sem ADR.
- WP-03 (12/09): detectar e avisar, não paginar por agora — checa se o SELECT bateu em 1000
  linhas, avisa nomeando a coleção. Paginação real só se algum workspace real bater o limite.
- WP-01 (12/09): migração 20260912000000 aplicada e verificada. ai-gateway/linkedin-publish
  redeployados (ver §5 do HANDOFF). Desbloqueia WP-08.
- WP-09 (12/09): 403 confirmado como cliente anon key sem JWT — resolvido pelo redeploy do
  WP-01, sem ticket de correção próprio.
- WP-08 (12/09): nenhum pacote @ghost/* foi publicado de verdade no JSR. Decisão: import
  relativo em vez de JSR. check:deploy ganha checagem contra jsr:@ghost.
```

Se alguma faltar, é porque a sessão terminou antes de colar — colar agora, na ordem certa.

---

# 5. ESTADO REAL DO DEPLOY (confirmar isto primeiro, antes de qualquer outra coisa)

## 5.1 O que já foi feito e verificado

- Migração `20260912000000` aplicada no projeto remoto, CHECK com as 14 operações confirmado
  via `pg_get_constraintdef`. 27/27 migrações locais batem com o remoto, drift zero.
- `ai-gateway`: redeployada, **versão 5**, `updated_at: 2026-09-12T13:11:00.894Z`. Ponto de
  entrada Deno é `packages/ai-gateway/src/index.deno.ts`, que re-exporta **só** `prompts.ts` e
  o tipo `AiOperation` de `@ghost/domain` (não o `gateway.ts` inteiro — esse tinha re-exports
  internos com extensão `.js` que o bundler do Supabase não resolve). Em produção: fix do 403
  (cliente com JWT do usuário), fix do F1 (insert do `ai_run` com `status:"running"` antes do
  provedor), as 14 operações reais via `prompts.ts`, rate limiter server-side ativo.
- `linkedin-publish`: redeployada, **versão 3**, `updated_at: 2026-09-12T13:07:36.981Z`. Ponto
  de entrada Deno é `packages/linkedin/src/index.deno.ts`. Em produção: código real de
  `createPost`, `getMe`, `normalizeAuthorUrn`, `TokenExpiredError`.
- `tsconfig.base.json` ganhou `"allowImportingTsExtensions": true` (necessário pros re-exports
  `.ts` do ponto de entrada Deno não quebrarem o `tsc` do resto do monorepo). `pnpm run
  typecheck` rodado nos 9 pacotes, exit code 0.

## 5.2 O que NÃO está confirmado ainda — fazer isto antes de tocar em qualquer outra coisa

1. **Secrets do Resend** (`RESEND_API_KEY`, `RESEND_FROM`) — último estado conhecido era
   **ausente**. Não há confirmação nesta sessão de que foram configurados. Confirmar com
   `supabase secrets list` (só nomes, nunca os valores) antes de testar publicação.
2. **Teste real do Architect**: gerar um headline (ou about/hashtags) na app de verdade e
   confirmar que a resposta **não** tem `fallbackReason`/`source:"deterministic"`, e que
   `ai_runs` ganhou uma linha nova com `operation='generate_headline'` (ou equivalente) e
   `status='succeeded'`, e que `workspaces.ai_quota_used_tokens` subiu.
3. **Teste real de publicação**: publicar (ou agendar) um post de verdade e confirmar que um
   email chega via Resend — só depois de (1) estar confirmado.
4. **`linkedin-oauth-callback`** não foi tocada nesta sessão (continua versão 7, de 11/09) —
   vale um teste rápido de sanidade do fluxo de conexão OAuth completo, já que os pacotes que
   ela também usa (`@ghost/linkedin`) mudaram de forma de importação nas outras duas funções.

**Só depois destes quatro pontos confirmados** é que o WP-01 pode ser considerado
definitivamente fechado (a resposta escrita nele hoje já reflete o redeploy, mas não os
resultados dos testes — atualizar o ficheiro com o resultado quando existir).

---

# 6. PRÓXIMOS PASSOS PRIORITÁRIOS

1. Confirmar os 4 pontos do §5.2, nessa ordem.
2. Atualizar `docs/wayfinder/tickets/WP-01-provar-producao-f1-f2.md` com o resultado real dos
   testes (sucesso ou o que falhou).
3. Só então escrever o **WP-07** — reconciliar arquitetura, plano v2, issue-tracker e commits
   com o estado real. É o bilhete mais longo do mapa (cobre 13 inconsistências documentadas no
   relatório de 12/09, incluindo os três namespaces de "Fase" incompatíveis, as citações
   `file:line` que não batem com nenhuma árvore real, e os quatro commits de ontem cujas
   mensagens não descrevem o próprio conteúdo).
4. Depois do WP-07 fechar (mapa sem frontier), aí sim entra a fase de correção de código de
   verdade — Fases 4 a 7 do plano v2, reescritas com as decisões dos bilhetes (não mais com a
   saída "espera pelo Tauri" nem com a suposição de que a publicação JSR ia acontecer).
5. Mover `packages/local-store` para `attic/local-store` e limpar os três comentários
   enganadores (`store.ts:41-44`, `store.ts:261-264`, `packages/sync/src/sync.ts:4-7`) — decisão
   já tomada no WP-06, falta só a execução.
6. Adicionar `keyword_profiles` ao `hydrateFromCloud` (decisão do WP-02, é o item mais barato
   da lista, resolve o F4 sozinho).

---

# 7. PROTOCOLO PARA NOVA SESSÃO

1. Ler este HANDOFF.md.
2. Ler `docs/wayfinder/map.md` e confirmar que as linhas do §4 estão todas lá.
3. Ler os 9 bilhetes fechados, na ordem do §3.
4. Rodar os 4 pontos do §5.2 antes de qualquer trabalho novo — não assumir que passaram só
   porque o deploy teve sucesso.
5. Se os testes passarem: atualizar o WP-01, escrever o WP-07, só depois abrir qualquer plano
   de correção de código novo.
6. Se algum teste falhar: não empurrar pra frente — o achado vira ticket próprio (mesmo padrão
   do WP-09 nesta sessão), documentado com causa raiz antes de qualquer tentativa de correção.
7. Toda ação com efeito de produção (deploy, `db push`, `secrets set`, rotação de credenciais,
   publicação real no LinkedIn) continua exigindo autorização explícita do operador — nenhum
   agente decide isso sozinho, mesmo tendo acesso técnico via MCP.
8. Nenhuma citação `file:line` deve ser tratada como válida sem confirmar contra o `HEAD` atual
   do repositório — é a lição mais cara desta auditoria inteira.

---

# 8. REGRAS DE OURO DESTA SESSÃO

1. Prova de runtime antes de "fechado" — sempre.
2. Decisão de produto (cloud-first, o que sincroniza, o que fica local) não se infere, se
   pergunta — quando a ambiguidade for real, parar e perguntar, não assumir.
3. Ações com efeito externo são sempre humanas, mesmo com MCP disponível.
4. Mensagem de commit descreve o que o commit contém de verdade — não o que se pretendia fazer.
5. Um bilhete fecha com o que se encontrou, mesmo quando é pior do que a hipótese de trabalho —
   o WP-01 é o exemplo: a resposta certa não foi "confirmado", foi "está pior do que
   pensávamos, e aqui está exatamente o que falta".
