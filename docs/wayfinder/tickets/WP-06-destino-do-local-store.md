---
id: WP-06
title: "Destino do `local-store`: ligar de verdade ou arquivar (F10 / Fase 6)"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: []
blocks: [WP-02, WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-06 — Destino do `local-store`: ligar de verdade ou arquivar (F10 / Fase 6)

## Question

O produto é **cloud-first com memória volátil no browser** ou **offline-first com SQLite
cifrado local**? As duas respostas são compatíveis com o código de hoje; só uma é compatível
com o que os comentários prometem — e é ela que decide o WP-02.

## O estado da coisa (12/09)

- `packages/local-store`: SQLite cifrado (AES-256-GCM, PBKDF2 310k), 11 repositórios, outbox
  persistido — **pronto e sem nenhum consumidor em runtime**.
- Não é dependência de `apps/desktop` (`apps/desktop/package.json`); `src-tauri/src/lib.rs:6,14`
  só expõe `greet`.
- Mas o código **continua a afirmar o contrário**: `store.ts:41-44`, `store.ts:261-264` e
  `packages/sync/src/sync.ts:4-7`.
- É a mesma decisão adiada desde o plano v1.

## Answer

**Decisão: cloud-first.** O Postgres/Supabase é a fonte de verdade entre dispositivos; o
`MemoryStore` no browser é volátil por desenho, não por falta de terminar o trabalho. Não há
promessa pendente de "quando o Tauri estiver pronto" — essa porta fecha aqui.

**Destino do pacote.** `packages/local-store` sai do workspace ativo do monorepo: mover para
`attic/local-store` (não apagar — a implementação de criptografia AES-256-GCM/PBKDF2 fica como
referência caso um dia se decida por sync ponta-a-ponta cifrada; mas deixa de ser considerado
parte do produto e sai de qualquer `pnpm-workspace.yaml`/`tsconfig` que o inclua). Confirmar que
`apps/desktop` não tem nenhuma dependência indireta dele antes de mover.

**Destino dos três comentários enganadores** (quem for executar a Fase 6 corrige o texto, não
o comportamento — o comportamento já era este):
- `store.ts:41-44` — remover a frase sobre "o mesmo contrato é servido pelo lado Rust — SQLite
  local cifrado, via comandos IPC (a implementar)". Trocar por algo que descreva a realidade:
  cloud é a fonte de verdade, `hydrateFromCloud` é o mecanismo de sobrevivência a F5, não Rust.
- `store.ts:261-264` — mesma correção; a frase "a persistência real (SQLite cifrado) é feita
  pelo lado Rust/Tauri" sai.
- `packages/sync/src/sync.ts:4-7` — remover "a implementação real vive no `@ghost/local-store`";
  documentar que o outbox é a única persistência real entre sessões, e que o `MemoryStore` é
  intencionalmente volátil fora dele.

**Efeito sobre o WP-02.** A matriz de decisão por entidade perde uma saída que hoje só existia
na cabeça de quem lia os comentários: não há mais "espera pelo Tauri". Toda entidade que precisa
sobreviver a F5 ou a troca de dispositivo tem exatamente duas rotas — ganhar `enqueue` real +
entrar na hidratação (push+pull), ou ficar oficialmente local-e-volátil com aviso de proveniência
visível na UI. Nada fica num meio-termo silencioso.

**Efeito sobre a ressalva da Fase 3.** O saldo de créditos (`billingRequests` +
`creditTransactions`) não pode mais contar com "vai para SQLite local" como saída. Como é um
produto com plano pago, a recomendação natural para o WP-02 é tratar essas duas coleções como
sync obrigatório (rota 1), não como candidatas a ficar voláteis — um saldo que reseta em F5 é o
tipo de bug que gera ticket de suporte no dia 1.

**Pendência para o WP-07.** `docs/README.md:17` lista "Cache local: SQLite com outbox de
sincronização" como parte da stack do produto — isso descreve o pacote agora arquivado; precisa
sair do texto que descreve o estado atual.

**Registo formal:** `docs/adr/0001-persistencia-cloud-first.md` (anexo separado — é a primeira
ADR real do repo; `ADR-001/002/003` nunca existiram apesar de `ADR-004` ser citado 19 vezes, o
WP-07 tem de reconciliar essa numeração fantasma à parte).

Alternativas consideradas e por que ficaram de fora: offline-first via Tauri (adiava a decisão
pela terceira vez e não havia sinal de que o produto precisa funcionar sem rede); intermédio via
IndexedDB/OPFS no browser (resolveria F5 sem Rust, mas adiciona uma segunda fonte de verdade
local sem resolver o problema entre dispositivos, que é o que mais importa aqui).

## Execução (13/09)

1. **Movimentação física:** `packages/local-store` movido para `attic/local-store` via `git mv`.
2. **Desacoplamento do workspace:** scripts de `lint`, `typecheck`, `test` e `test:local-store` em `package.json` atualizados; `pnpm install` executado para atualizar árvore de dependências.
3. **Limpeza dos três comentários enganadores:**
   - `apps/desktop/src/lib/store.ts` (`AppStore` e `MemoryStore`): removidas promessas de SQLite/Tauri/Rust, documentada a arquitetura `cloud-first` (ADR-001) com sincronização via outbox (push) e `hydrateFromCloud` (pull).
   - `packages/sync/src/sync.ts` (`OutboxSource`): removida menção a `@ghost/local-store`, documentado o outbox como o único canal persistente entre sessões.
4. **Validação:** `typecheck`, `lint` e `test` (435 testes) 100% verdes em todos os 8 pacotes ativos do workspace.