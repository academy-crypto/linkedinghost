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