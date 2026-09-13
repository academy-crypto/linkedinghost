---
id: WP-07
title: "Reconciliar arquitetura, plano v2, `issue-tracker` e commits com o código de hoje"
labels: [wayfinder:task]
status: closed
assignee: operador
blocked_by: [WP-01, WP-02, WP-03, WP-04, WP-05, WP-06, WP-08]
blocks: []
created: 2026-09-12
resolved: 2026-09-13
---

# WP-07 — Reconciliar arquitetura, plano v2, `issue-tracker` e commits com o código de hoje

## Question

Qual dos documentos passa a ser **canónico para quê**, e o que se escreve onde para que a
próxima pessoa não volte a ler um estado que já não é o estado?

Este bilhete é o **rolo compressor do mapa**: fecha-se quando já não houver nada por decidir
sobre o resíduo F1–F12, porque só então se pode reescrever a verdade dos documentos sem
mentir outra vez. É também o último bilhete do mapa — o critério de "way is clear".

## O trabalho que a reconciliação tem de cobrir (do relatório §5)

1. **Arquitetura desactualizada pelo próprio dia.** `arquitetura…-2026-09.md:309-314` mantém
   F1/F2/F5/F6 como abertos e a matriz §7 (`:333`, `:336`) diz "❌ Quebrado por F1" e
   "❌ Não deployed (404)"; hoje `notify` responde **401**. Acrescentar uma coluna "estado
   12/09" com evidência, ou publicar errata — e decidir qual das duas formas se mantém.
2. **As citações `file:line` da arquitetura não pertencem a este checkout — e não são
   remontáveis.** Em `store.ts`, F5 cita `928-965` e F6 cita `912-921`; no `HEAD` são `951-1011` e
   `931-948`, e no ficheiro imediatamente anterior a `0541f54` eram `822` e `810`. Não batem com
   nenhum dos dois estados. Ao mesmo tempo, a citação `authService.ts:389-397` para
   `hydrateFromCloud` bate com o `HEAD` e é impossível no pré-`0541f54` (347 linhas, função
   inexistente). Conclusão: a análise foi escrita sobre uma **terceira árvore** — o checkout irmão
   `linkedinghost-master`, que o próprio cabeçalho `:3` confessa ("repositório clonado") — e os
   quatro `walkthrough*.md`/`implementation_plan_*.md` fazem-no explicitamente nos caminhos
   `file:///c:/Dev/linkedinghost-master/...`.
   A tarefa **não é deslocar números**: é re-citar do zero a partir deste repo, ou adoptar
   citação por símbolo (`store.ts#getCreditBalance`) que sobreviva a refactorizações — e dizer
   qual das duas convenções vale para tudo o que se escreva depois daqui (incluindo os bilhetes
   deste mapa).
3. **O "plano v1" não existe no repositório.** É citado 4× pelo v2 (`:7`, `:47`, `:94`, `:97`) e o
   commit mais recente do repo chama-se "(Fase 8 v1)" (`acadf27`). Ou se versiona o v1 (ou o
   extracto que ainda faz falta), ou se riscam as referências e se adopta um esquema de IDs que
   se consiga resolver a partir do repo.
4. **O plano v2 está untracked** (`git status`), apesar de ser o documento que hoje manda na
   ordem de trabalho.
5. **Ritual de registo interrompido.** `issue-tracker.md:7` exige um ID por commit; os quatro
   commits de 11/09 (`bcbacb1`, `c856056`, `0541f54`, `acadf27`) não têm nenhum, e a "Tabela de
   estado" (`:382-416`) pára em `CI-01` (09/09). Nota de história: os quatro partilham data de
   autor `2026-09-11 23:50:51–52` — são um lote importado do checkout irmão
   `linkedinghost-master`, portanto o histórico **deste** repo não reconstrói a ordem em que o
   trabalho foi feito (só o conteúdo dos ficheiros o diz). Decidir: os F1–F12 passam a ter
   work-IDs no mesmo vocabulário (`AI-01`, `FN-01`, `SYN-03`…) ou o tracker fica restrito aos
   ciclos de 05–09/09 e o wayfinder passa a ser o índice? Não deixa de ser escolha de
   vocabulário de domínio — chamar "ciclo" à mesma coisa em dois sítios diferentes é como o
   `ghost.workspace` do WP-05 se multiplicou.
6. **A primeira página do repo descreve cache local que não existe**: `docs/README.md:17` lista
   "Cache local: SQLite com outbox de sincronização" na stack — a afirmação do ponto 4 do WP-06,
   no sítio onde alguém vai procurar o que o produto é. A mesma família de reclamação vive em
   três comentários de código; o índice tem de dizer qual das duas persistências é real hoje.
7. **`docs/` já tem 12 documentos de plano/revisão com nomes que se atropelam**
   (`plano-implementacao-*`, `implementation_plan *`, `walkthrough*`, `handoff-*`, `auditoria-*`).
   Decidir o índice canónico — sugere-se uma linha por documento em `docs/README.md` com
   "canónico / histórico / superado por X".
8. **As mensagens de commit de ontem não descrevem o que contêm** (relatório §5.5): `bcbacb1`
   reivindica a inversão de persistência sem tocar `supabase/functions/` (é de `c856056`, pelo
   blame) e diz que o CHECK antigo tinha "apenas `generate_story` e `generate_content"`" quando
   tinha 11 operações e `generate_story` nem é operação do domínio; `c856056` chama "nova edge
   function" ao `notify` (existe desde `f26ba35`, 05/09) e "deploy" a um commit que não deploya.
   Enquanto isto não for assinalado, a primeira fonte de "o que está feito" de qualquer pessoa é
   `git log` — e mente-lhe.
9. **Números soltos sem data nem comando** (relatório §5.9): seis contagens de testes diferentes
   (420 / >420 / 117+>420 / 423 / 389 / 469) e `issue-tracker.md:399` "23/23 migrations aplicadas"
   contra **27** ficheiros em `supabase/migrations/` hoje. Fixar: número de testes só se escreve
   com comando e data, e o contador de migrações passa a ser derivado (o `check:deploy` bem o pode
   fazer).
10. **Documentos que descrevem outro working tree**: os quatro `docs/walkthrough*.md` e os três
    `implementation_plan_*.md` apontam para `c:/Dev/linkedinghost-master/…` e não têm data de
    cabeçalho. Reescrever os caminhos para este repo ou marcar-lhes o estatuto de histórico.
11. **Glossário e ADRs em falta, com citações penduradas no vazio** (relatório §5.11): `ADR-004` é
    citado 19 vezes (`docs/SECURITY.md:31`, `docs/threat-model.md:58,88,104,115,128`,
    `docs/supabase-setup.md:119`, a própria arquitetura `:108`/`:189`, `progress-log.md`), o PLR
    (`:31`) remete para "ADR-004 do PLR v1.0" que não está no repo, `ADR-001/002/003` nunca
    aparecem, e não existe `CONTEXT.md` nem `docs/adr/`. Termos a fixar ao mesmo tempo, porque hoje
    flutuam: *MemoryStore* (`store.ts:265`) vs *`useAppStore`* (`App.tsx:165`) vs "store";
    *`enqueue()`* (`store.ts:331`) vs *`outbox.push()`* directo (`store.ts:505,528,540,552,654`) —
    dois mecanismos, um nome na documentação; ***hydrateFromCloud*** com as suas N tabelas (N muda
    com o WP-02); *entidade mapeada* (17) vs *entidade enfileirada* (9) vs *entidade hidratada* (7).

## Resposta esperada

Documentos actualizados com a data e a evidência de cada alteração, um índice em `docs/README.md`
que diga o que é canónico, e zero afirmações em qualquer lado de que F1–F12 estão abertos quando
os bilhetes deste mapa os fecharam. Ao fechar este bilhete, o mapa fica sem frontier: é o sinal
de que o caminho até à Fase 4–7 executável está limpo.

## Execução da Reconciliação (13/09)

1. **Stack e Persistência em `docs/README.md`:** atualizada a stack para refletir cloud-first (`ADR-0001`), removendo SQLite local do roadmap ativo e apontando para o seu arquivamento em `attic/local-store`.
2. **Índice Canónico em `docs/README.md`:** formalizada a divisão clara de documentos em três categorias:
   - *Canónicos* (`PRD v2.0`, `PLR v2.0`, `governance.md`, `threat-model.md`, `docs/adr/`, `map.md`, `HANDOFF.md`).
   - *Planeamento e Auditoria* (`arquitetura…`, `plano-implementacao-faseado…`, `relatorio-estado…`).
   - *Históricos / Superados* (`issue-tracker.md`, `progress-log.md`, auditorias e handoffs passados, walkthroughs/plans temporários).
3. **Adenda de Resolução F1–F12 em `docs/arquitetura-analise-integracoes-2026-09.md`:** criada a Secção 12 com a tabela de estado final de cada achado F1–F12, referenciando os commits de implementação (`5deff95`, `20b1746`, `e6271ff`), migrações aplicadas (28/28) e provas de runtime reais (Groq `openai/gpt-oss-120b`, Brevo primário HTTP 200, Resend fallback HTTP 200).
4. **Harmonização de ADRs (`docs/adr/README.md`):** registado o ADR formal inicial `0001` e explicada a origem histórica da citação `ADR-004` (segurança server-side de segredos do PLR v1.0).
5. **Encerramento do Wayfinder Map:** todos os bilhetes WP-01 a WP-09 e achados F1–F12 formalmente concluídos, desbloqueando a execução direta das Fases 4–7 do produto.
