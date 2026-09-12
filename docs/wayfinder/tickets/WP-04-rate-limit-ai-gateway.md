---
id: WP-04
title: "Rate-limit da `ai-gateway`: aceitar a quota de BD ou construir guarda partilhada (F9)"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: []
blocks: [WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-04 — Rate-limit da `ai-gateway`: aceitar a quota de BD ou construir guarda partilhada (F9)

## Question

O rate-limit in-memory por instância Deno é **suficiente** enquanto guarda de abuso, ou é
ruído de segurança que devemos parar de fingir que protege alguma coisa?

## Answer

**Decisão: aceitar a quota de BD como o limite efetivo** (opção 1 das três levantadas).

Razão: desde que o registo do `ai_run` passa a anteceder a chamada ao provedor (Fase 1, já
fechada), a quota mensal por workspace (`ai_quota_monthly_tokens`/`ai_quota_used_tokens`) não
pode mais ser furada por um INSERT que rebenta — ela é a guarda real contra o dano que
realmente importa, que é gasto descontrolado de tokens por workspace. O rate-limit in-memory
por instância nunca protegeu contra conta comprometida ou chave partilhada (um atacante com
múltiplas requisições simultâneas bate em instâncias Deno diferentes e cada uma tem o seu
próprio `Map`) — só amortece clique repetido acidental de UX, que é cosmético, não segurança.

Investir em guarda persistente (tabela dedicada / Redis, opção 2) só se justifica se aparecer
um cenário concreto que a quota de BD não cobre — por exemplo, custo por requisição individual
alto o bastante para que um workspace inteiro seja drenado *dentro* do teto mensal de forma
disruptiva antes de alguém notar. Não há esse sinal hoje.

**O que muda no código:** trocar o comentário em `supabase/functions/ai-gateway/index.ts:32-58`
de "não partilhado entre instâncias — suficiente para abuso acidental" (que soa a ambição não
cumprida) para algo que declare a decisão: o rate-limit in-memory existe só para suavizar clique
repetido de UX; a proteção real de custo é a quota de BD, verificada e atualizada por
requisição. Não mexe em comportamento, só no texto que descreve a intenção.

**Registo:** esta decisão fica documentada no próprio comentário do código (acima) e pode
entrar como nota em `docs/threat-model.md` — não abre ADR própria, porque não é difícil de
reverter nem surpreende quem ler o código depois (os dois critérios que justificariam uma ADR
não se aplicam aqui).

**Nota para o `Not yet specified` do mapa:** como a decisão foi "aceitar", a guarda partilhada
que serviria também o ciclo `IDEM-01` (idempotência in-memory) não tem por que nascer agora —
fica de facto fora de escopo até haver sinal novo de abuso real.