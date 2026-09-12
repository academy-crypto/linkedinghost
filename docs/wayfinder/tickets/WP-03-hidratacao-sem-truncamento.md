---
id: WP-03
title: "Hidratação sem truncamento silencioso (F7 / Fase 5)"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: [WP-02]
blocks: [WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-03 — Hidratação sem truncamento silencioso (F7 / Fase 5)

## Question

Quando um workspace passa das 1000 linhas numa tabela hidratada, o utilizador deve receber
**dados completos** (paginação real) ou **dados incompletos com um aviso visível**? Qual dos
dois é o contrato que queremos, e o que é que ele custa em arranque de app?

## Answer

**Decisão: detectar e avisar, não paginar — por agora.**

Razão principal: o WP-02 já quase dobrou o número de tabelas hidratadas (de 7 para até 14,
contando as que ainda precisam de mapeamento antes de entrar). Paginação completa em `range()`
sobre 14 SELECTs paralelos no login é o tipo de coisa que se decide com dado real de uso, não
antecipadamente — hoje não há sinal de nenhum workspace perto de 1000 linhas em nenhuma tabela.
Construir paginação completa agora é resolver um problema que ainda não apareceu, ao custo de
mais round-trips no arranque de todo mundo.

**O que muda:** cada um dos SELECTs de `hydrateFromCloud` passa a checar se o resultado bateu
exatamente em 1000 linhas (o `max_rows` do `config.toml`) — não precisa de um `count()` separado,
o próprio tamanho do array já responde. Se bater, a tabela em questão entra numa lista de
"parcialmente carregado" que o front expõe como aviso visível (banner discreto no Dashboard,
não bloqueante: "alguns dados podem não ter sido carregados — workspace com mais de 1000
registos em <nome da coleção>"). O aviso nomeia a coleção específica, não é genérico.

**Quando isso deixa de ser suficiente:** se um workspace real bater o limite (o próprio aviso
serve de sinal — é assim que se descobre que virou necessário), aí sim vale investir em
paginação real para aquela tabela especificamente, não para as 14 de uma vez. Registar essa
condição de gatilho no comentário do código, pra quem revisitar isto não ter que redescobrir.

**Custo de arranque:** zero round-trips extra — a checagem é sobre o resultado que já foi
buscado, não uma chamada adicional. `Promise.allSettled` continua igual.

**Como se prova:** um teste local (seed de teste, não pgTAP — é comportamento do front, não do
banco) que popula `MemoryStore`/mock do Supabase client com >1000 registros numa das tabelas e
confirma que o aviso aparece nomeando a coleção certa. Não depende de ambiente ligado ao
projeto real.

**Registo:** comentário em `hydrateFromCloud` explicando a decisão e o gatilho de quando
reconsiderar; não abre ADR (reversível sem custo, não é decisão de arquitetura, é ajuste de UX).

## Efeito sobre o WP-07

O conjunto final de tabelas hidratadas (dependente de quais das 3 entidades sem mapeamento do
WP-02 avançarem) precisa estar estável antes do WP-07 escrever a versão reconciliada da
arquitetura — não vale a pena documentar um número que ainda vai mudar com a implementação da
Fase 4.