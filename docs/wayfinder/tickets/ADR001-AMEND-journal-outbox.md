---
id: ADR001-AMEND
title: "Emenda à ADR-001: journal de transporte do outbox no browser (OUTBOX-01/LEAK-01)"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: []
blocks: []
created: 2026-09-14
resolved: 2026-09-14
---

# ADR001-AMEND — Emenda à ADR-001: journal de transporte no browser

## Questão

A ADR-001 (Aceite 2026-09-12) declara que "o `MemoryStore` no browser é volátil
por desenho — o que não estiver coberto por sync perde-se num F5, e isso é um
**comportamento aceite**" e rejeitou explicitamente a alternativa
"IndexedDB/OPFS no browser". A sessão de 2026-09-14 implementou (OUTBOX-01) um
**journal de transporte em `localStorage`** (`ghost.outbox.v1:<uid>`) exatamente
para tapar a perda de mutações <2s antes do F5 — estatuto: não é fonte de
verdade (as entradas saem com `markSent`; `purgeOnLogout` apaga o rasto;
`bindUser` limpa memória na troca de conta), mas é *browser-persistence* que a
ADR rejeitou sem nomear esta forma.

## Decisão pedida ao humano

1. **Aceitar a emenda** (redigir no §Consequências da ADR-001): "a perda em F5 é
   aceite para estado não-cometido; exceção mínima: fila de outbox ainda não
   aplicada no Postgres pode sobreviver ao F5 como *transport journal* por
   sessão, chave por dono, apagada no logout." → fecha OUTBOX-01/LEAK-01 como
   conformidade.
2. **Rejeitar** → reverter o journal (rollback `git revert 9e5f985` + o hunk
   LEAK-01) e aceitar a perda <2s como estava; o teste `outboxJournal.test.ts`
   sai com a reversão.

## Contexto adicional (ameaça documentada a 2026-09-14)

O journal guarda **payloads em plaintext** (títulos de histórias, rascunhos —
dado pessoal) no browser. Mitigações em vigor: chave por dono ligado à instância,
purga no logout, memória resetada na troca de conta. Em Tauri com webview
partilhada isto é risco real — a alternativa aprovável seria só persistir
`{id, entity, entityId}` (identificadores) e reconstituir o payload da cloud…
mas as ops nunca-sincronizadas **não existem na cloud**, logo não são
recuperáveis sem payload local. Este triângulo (perda vs plaintext vs ADR) é a
decisão a tomar. Ver `docs/threat-model.md` §4 (bullets corrigidos a 2026-09-14)
e `docs/relatorio-diagnostico-reload-2026-09-14.md` §8.

## Resolução (2026-09-14 — dono do projeto)

**Emenda aceite** nos termos: "o outbox em localStorage fica como cache de
recuperação temporária, com `bindUser()` e `purgeOnLogout()` como salvaguarda
contra vazamento entre contas." A redação formal vive na **ADR-001
§Emenda (2026-09-14)**; este bilhete fica como trilha da decisão. A alternativa
2 (reverter OUTBOX-01) fica arquivada.
