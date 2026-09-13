---
id: WP-09
title: "Diagnosticar o 403 'não és membro deste workspace' na ai-gateway deployed"
labels: [wayfinder:task]
status: closed
assignee: operador
blocked_by: []
blocks: [WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-09 — Diagnosticar o 403 "não és membro deste workspace" na `ai-gateway` deployed

## Question

Por que a checagem de `is_workspace_member` dentro da `ai-gateway` deployada recusa o próprio
dono do workspace com 403, e isso desaparece sozinho com o redeploy do WP-01, ou é bug
independente?

## Answer

**Confirmado, e é o segundo caso — o redeploy resolve.** O código deployado (v4, 28/08) cria o
cliente Supabase com a `anon key`:

```ts
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } },
});
```

Com isso, `auth.uid()` dentro do Postgres é `NULL` no momento em que `is_workspace_member` é
chamada — a função RPC compara `auth.uid() = user_id` e nunca bate, então devolve `false` e a
API corta com 403, mesmo para o dono real do workspace. Não é um problema de schema desalinhado
como a hipótese original considerava; é simplesmente a função nunca ter propagado o JWT do
usuário pro cliente Supabase que ela mesma cria.

O código atual em `packages/ai-gateway`/`ai-gateway/index.ts:133-138` já cria o cliente
autenticado com o Bearer JWT recebido no request, não a anon key — ou seja, **esta correção já
está feita no repositório**, só nunca foi deployada. Não precisa de trabalho novo: o redeploy
do WP-01 (com import relativo, conforme o WP-08) traz esta correção junto.

**Não é bug independente.** Fecha como resolvido pelo mesmo deploy que fecha a Fase 1 — não
precisa de ticket separado nem de código adicional. Se o 403 persistir depois do redeploy, aí
sim reabre-se investigação, mas a causa está identificada e a correção já escrita.
