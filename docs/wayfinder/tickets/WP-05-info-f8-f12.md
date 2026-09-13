---
id: WP-05
title: "Itens INFO F8 e F12: falha explícita do `redirect_uri` e chave canónica do workspace"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: []
blocks: [WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-05 — Itens INFO F8 e F12: falha explícita do `redirect_uri` e chave canónica do workspace

## Question

Dois cantos de ruído que só pedem uma decisão cada: (a) quando falta `VITE_SUPABASE_URL`, a app
deve **falhar às claras** ou montar um `redirect_uri` provavelmente errado; (b) qual das duas
chaves de `localStorage` é a dona do "workspace actual".

## Answer

### F8 — política do `redirect_uri`

**Decisão: falhar às claras**, mesma forma que já existe para `client_id` em falta
(`linkedinConnect.ts:32-35`). `buildAuthorizeRedirect` passa a devolver `{ ok:false, error }`
quando `VITE_SUPABASE_URL` não estiver definido, em vez de montar
`${origin}/functions/v1/linkedin-oauth-callback` (host que não serve Edge Functions e que hoje
só produz um erro opaco do lado do LinkedIn, depois do redirect já ter acontecido).

Razão: um erro no momento certo (antes de sair da app) é sempre melhor que um erro depois do
usuário já ter saído pro LinkedIn e voltado sem entender por quê. `SettingsPage` mostra esse
`error` no mesmo lugar onde já mostra o erro de `client_id` ausente — não precisa de UI nova,
só reaproveitar o padrão que já existe.

### F12 — chave canónica do workspace

**Decisão:** `ghost.workspace` (`appState.ts`) é a canónica, porque é onde vive a sessão — faz
sentido workspace e sessão morarem na mesma peça de estado.

`ghost_current_workspace` (`store.ts:414,456`) migra-na-leitura uma vez (ler o valor antigo se
o novo ainda não existir, gravar no lugar certo, nunca mais escrever na chave antiga) e depois
some do código. Não precisa de janela de compatibilidade longa — como o produto é cloud-first
(ADR-001), o pior cenário de uma sessão sem workspace memorizado é só pedir login de novo, não
perda de dado.

**O que muda no código:** `store.ts` para de ler/escrever `ghost_current_workspace` direto;
troca por ler/escrever através do mesmo helper que `appState.ts` já usa pra `ghost.workspace`.
Um único ponto de leitura/escrita, uma única chave.

**Registo:** ambas as decisões (F8 e F12) são de uma linha, ficam no próprio código (comentário
onde a lógica muda) — nenhuma abre ADR, pelo mesmo critério do WP-04: fáceis de reverter, não
surpreendem ninguém.

---

## Implementação (13/09/2026)

Ambas as decisões (F8 e F12) foram implementadas em código com testes unitários dedicados:

1. **F8 — `redirect_uri` explícito e falha às claras (`linkedinConnect.ts`)**:
   - `buildAuthorizeRedirect` valida `VITE_SUPABASE_URL` quando nenhum `redirectUri` explícito é fornecido.
   - Devolve `{ ok: false, error: "Requer configuração do URL do Supabase (VITE_SUPABASE_URL)" }` se a variável não estiver definida.
   - Eliminado qualquer fallback para `${origin}/functions/v1/linkedin-oauth-callback`.
   - `SettingsPage.tsx` captura `!res.ok` e renderiza o erro no banner de alerta de erro antes do utilizador sair da aplicação.

2. **F12 — Chave canónica do workspace e migração-na-leitura (`workspaceStorage.ts`, `appState.ts`, `store.ts`)**:
   - Criado helper canónico `apps/desktop/src/lib/workspaceStorage.ts` com `getStoredWorkspace` e `saveStoredWorkspace`.
   - Chave canónica única: `ghost.workspace`.
   - Migração-na-leitura: se `ghost.workspace` não existir e a chave legada `ghost_current_workspace` estiver presente no storage, o helper migra o objeto para `ghost.workspace` e limpa a chave legada.
   - `apps/desktop/src/lib/appState.ts` e `apps/desktop/src/lib/store.ts` atualizados para usar exclusivamente o helper canónico.
   - `ghost_current_workspace` removido de `store.ts` e `appState.ts` (zero referências diretas ou leituras mortas).

3. **Ficheiros modificados e criados**:
   - `apps/desktop/src/lib/workspaceStorage.ts` (novo helper canónico)
   - `apps/desktop/src/lib/workspaceStorage.test.ts` (novos testes de persistência e migração)
   - `apps/desktop/src/lib/linkedinConnect.ts` (validação e erro explícito de `VITE_SUPABASE_URL`)
   - `apps/desktop/src/lib/linkedinConnect.test.ts` (teste unitário para `VITE_SUPABASE_URL` ausente)
   - `apps/desktop/src/lib/appState.ts` (uso de `workspaceStorage`)
   - `apps/desktop/src/lib/store.ts` (uso de `workspaceStorage` e remoção de `ghost_current_workspace`)
   - `apps/desktop/src/lib/store.test.ts` (teste de migração de workspace em `store.getWorkspace`)
   - `docs/wayfinder/tickets/WP-05-info-f8-f12.md` (registo desta implementação)

4. **Validação**:
   - `pnpm run typecheck` passou com 0 erros em todos os 9 pacotes.
   - `pnpm run lint` passou com 0 erros.
   - `pnpm run test` passou com 100% de sucesso (20/20 ficheiros e 156/156 testes no desktop; 476/476 testes no monorepo).