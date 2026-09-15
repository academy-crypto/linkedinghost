# ADR-001 — Persistência é cloud-first; `local-store` arquivado

**Status:** Aceite — 2026-09-12 · **Emendada — 2026-09-14** (ver §Emenda; decisão do
dono do projeto registada em `docs/wayfinder/tickets/ADR001-AMEND-journal-outbox.md`)
**Decide:** WP-06 (`docs/wayfinder/tickets/WP-06-destino-do-local-store.md`)

## Contexto

`packages/local-store` (SQLite cifrado, AES-256-GCM, PBKDF2 310k, 11 repositórios, outbox
persistido) foi construído mas nunca ligado a nenhum runtime: não é dependência de
`apps/desktop`, e o lado Tauri (`src-tauri/src/lib.rs`) só expõe o comando `greet`. Apesar
disso, três comentários no código (`store.ts:41-44`, `store.ts:261-264`,
`packages/sync/src/sync.ts:4-7`) descrevem esse pacote como se já fosse a persistência real do
lado desktop. Essa contradição bloqueava o WP-02 (contrato de persistência por entidade
volátil): sem saber se o produto ainda vai ganhar SQLite local, não dava para decidir o destino
de `billing_request`, `credit_transaction`, `media_item` e as outras entidades que hoje só
vivem em memória.

## Decisão

O produto é **cloud-first**. Postgres/Supabase é a fonte de verdade entre dispositivos, via o
par push (outbox → `SupabaseGateway`) + pull (`hydrateFromCloud`) já em produção. O
`MemoryStore` no browser é volátil por desenho — o que não estiver coberto por sync perde-se
num F5, e isso é um comportamento aceite, não uma lacuna a fechar depois.

`packages/local-store` deixa de ser considerado caminho do produto. Move-se para
`attic/local-store`: sai do workspace ativo (dependências, `tsconfig`, build), mas o código
fica preservado como referência, caso um dia haja necessidade real de sync ponta-a-ponta
cifrada.

## Consequências

**Positivas:** a pergunta "onde vive o dado" passa a ter uma resposta única — cloud ou
explicitamente volátil — sem uma terceira opção fantasma a complicar cada decisão de entidade.
O WP-02 pode avançar sem esperar por uma implementação Rust que nunca tinha prazo. A superfície
de manutenção encolhe (um mecanismo de persistência, não dois).

**Negativas / custos aceites:** o produto não funciona offline. Qualquer entidade que não
ganhar sync real (WP-02 decide quais) perde dados em qualquer F5 ou troca de dispositivo — isso
tem de ficar visível para quem usa a app, não escondido. Se no futuro houver requisito de uso
offline sério (ex: segurança em ambiente sem rede confiável, dado o público de hotelaria), esta
decisão terá de ser revista, e o pacote arquivado é o ponto de partida natural para isso.

## Alternativas consideradas

1. **Offline-first via Tauri** (ligar `local-store` por comandos Rust/`tauri-plugin-sql`) —
   rejeitada por agora: adiava pela terceira vez uma decisão que já tinha dois planos de adiamento
   às costas, sem sinal de requisito de produto que justifique o esforço.
2. **Intermédio via IndexedDB/OPFS no browser** — rejeitada: resolveria a perda em F5 sem exigir
   Rust, mas cria uma segunda fonte de verdade local sem resolver sincronização entre
   dispositivos, que é o problema que mais importa para um produto usado em desktop e web.

## Emenda (2026-09-14) — journal de recuperação temporária do outbox

O parágrafo da Decisão que diz "o que não estiver coberto por sync perde-se num F5,
e isso é um comportamento aceite" passa a ler-se com esta exceção formalizada:

**Uma fila de outbox ainda não aplicada no Postgres pode sobreviver a um F5 como
*cache de recuperação temporária* no `localStorage` do browser**
(`ghost.outbox.v1:<user-id>`, implementado em OUTBOX-01/LEAK-01,
`apps/desktop/src/lib/store.ts`). A alternativa 2 ("IndexedDB/OPFS como segunda
fonte de verdade") continua rejeitada; o journal não é segunda fonte de verdade
porque:

1. **Não é lido como estado** — é apenas re-hidratado no arranque do mesmo dono, e
   cada entrada desaparece com `markSent` quando a cloud a confirma.
2. **É chaveado pelo dono da fila ligado à instância do store**, nunca pela sessão
   existente à hora da escrita (lição LEAK-01: a app é singleton e sobrevive a
   trocas de conta sem reload).
3. **`bindUser()` limpa a memória e soca o journal na troca de dono**;
   **`purgeOnLogout()` apaga o journal no logout explícito** — salvaguardas
   formais contra fuga entre contas, aceites pelo dono do projeto como condição da
   emenda.

Custos reconhecidos desta exceção: os payloads do journal são **plaintext** no
browser (decisão consciente para browser de utilizador único; a alternativa —
persistir só identificadores — era impossível, porque operações nunca sincronizadas
não existem na cloud para reconstituir). Em Tauri com webview partilhada o risco
fica apontado no `docs/threat-model.md` §4. "Perda em F5 é aceite" passa a aplicar-se
apenas a **estado não-cometido à store** (valores em digitação, ecrãs voláteis) —
as mutações já cometidas e enfileiradas têm direito a sobreviver.

## Nota sobre numeração

Esta é a primeira ADR real neste repositório. `ADR-004` é citado 19 vezes em `docs/SECURITY.md`,
`docs/threat-model.md`, `docs/supabase-setup.md` e na arquitetura, e `ADR-001/002/003` nunca
existiram apesar de serem implícitos por essa numeração. Esta ADR nasce como `001` porque é a
primeira que de facto existe; reconciliar as citações a `ADR-004` (ou renumerar) é trabalho do
WP-07, não desta decisão.

## Desdobramento prático

O contrato entidade-a-entidade decorrente desta decisão está formalizado na matriz do [WP-02](file:///c:/Dev/linkedinghost/docs/wayfinder/tickets/WP-02-contrato-de-persistencia.md) (`docs/wayfinder/tickets/WP-02-contrato-de-persistencia.md`), definindo quais entidades sincronizam via outbox e `hydrateFromCloud`, e quais são locais por desenho.