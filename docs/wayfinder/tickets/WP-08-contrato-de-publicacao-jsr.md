---
id: WP-08
title: "Contrato de publicação JSR ↔ Edge Functions: como é que `@ghost/*` chega ao que corre"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: [WP-01]
blocks: [WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-08 — Contrato de publicação JSR ↔ Edge Functions: como é que `@ghost/*` chega ao que corre

## Question

Quando alguém muda um prompt em `packages/ai-gateway/src/prompts.ts`, o que tem de acontecer,
por quem e em que ordem, para que a Edge Function deployada passe a correr esse código?

## Answer

**O fato que o WP-01 trouxe muda a pergunta.** Não é "que versão está publicada" — é que
**nenhuma versão está publicada**. As duas funções deployadas (`ai-gateway` v4 de 28/08,
`linkedin-publish` v2 de 11/09) têm zero ocorrências de `jsr:@ghost` no código que corre; ambas
são versões monolíticas anteriores à existência do import JSR no repositório. `jsr.io/@ghost/*`
devolve 404 no registo público. A CI só roda `--dry-run` desde sempre. Ou seja: o desenho
"Edge Functions importam `packages/` via JSR" nunca saiu do papel — é arquitetura pretendida,
não arquitetura em produção, apesar de dois documentos (a arquitetura de 11/09 e o próprio
código local) descreverem como se já estivesse.

**Decisão: abandonar o JSR como canal de publicação por agora, usar import relativo.** Trocar
`jsr:@ghost/ai-gateway` e `jsr:@ghost/linkedin` nas duas Edge Functions por caminho relativo
direto a `packages/ai-gateway/src` e `packages/linkedin/src`. Isto preserva a propriedade que
importava de verdade — o código roda a partir de uma única fonte em `packages/`, sem
duplicação manual — só troca o transporte: sem depender de um registo externo, sem versão pra
gerir, sem token pra configurar. O `deno.json` do `supabase/functions` deixa de resolver
`@ghost/*` por import map JSR e passa a apontar pro caminho relativo (ou remove a entrada, se o
import relativo direto dispensar o import map).

**Por que não publicar de verdade agora:** publicar no JSR exigiria decidir política de versão
(o `^0.0.1` de hoje é uma fixação efetiva, JSR não deixa republicar a mesma versão), obter
token de publicação, e resolver `deno.lock` — três decisões que não têm dono nem urgência
comparada a destravar o deploy de hoje. Se no futuro houver razão real pra publicar de verdade
(por exemplo, outro consumidor externo dos pacotes, fora deste monorepo), essa decisão pode ser
revisitada com uma ADR própria — não precisa nascer sob pressão de destravar um redeploy.

**O que a CI passa a provar:** o `check:deploy` (do bloco "Fase 8 v1") ganha uma checagem nova —
nenhuma Edge Function pode importar `jsr:@ghost/*` enquanto essa política valer, só caminho
relativo a `packages/`. Isso substitui a validação `--dry-run` de publicação, que deixa de fazer
sentido manter rodando pra um alvo que não se pretende mais publicar.

**Proveniência:** com import relativo, "que código está rodando" deixa de ser pergunta — é
literalmente o `HEAD` do repo no momento do deploy. Não precisa mais de `functions download`
pra descobrir isso; o histórico de deploy (`updated_at` de cada função) já basta.

## Efeito sobre o WP-07

A arquitetura de 11/09 elogia (§8) "a duplicação foi eliminada" com base no import JSR — essa
frase estava descrevendo intenção como se fosse fato, e o WP-01 provou que nunca foi fato. O
WP-07 precisa corrigir essa afirmação específica, não só as citações `file:line` já
identificadas.