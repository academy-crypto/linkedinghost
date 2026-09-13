---
id: WP-02
title: "Contrato de persistência por entidade volátil (F3/F4 / Fase 4)"
labels: [wayfinder:grilling]
status: closed
assignee: operador
blocked_by: [WP-06]
blocks: [WP-03, WP-07]
created: 2026-09-12
resolved: 2026-09-12
---

# WP-02 — Contrato de persistência por entidade volátil (F3/F4 / Fase 4)

## Question

Para **cada** entidade que hoje só vive em memória, qual das três coisas é verdade:
*sincroniza*, *é local por desenho (e a UI diz-no)*, ou *nem existe enquanto conceito
persistente*? E o `keyword_profiles`, que já faz push sem pull, fica com que contrato?

## Answer

Decidido a partir da ADR-001 (cloud-first, sem persistência local via Tauri): não há mais
saída de "espera pelo Tauri" para nenhuma destas entidades. É sincroniza ou é volátil por
desenho — nada fica num meio-termo.

### Matriz entidade → decisão

| Entidade | Decisão | Razão de produto |
|---|---|---|
| `keyword_profiles` | **Sincroniza (corrigir pull)** | já tem push; falta só entrar no `hydrateFromCloud`. Perder edição feita noutro dispositivo é o bug F4, corrige-se primeiro por ser o mais barato |
| `billing_request` | **Sincroniza** | é o histórico de pedidos de mudança de plano; some num F5 e o usuário perde prova de ter pedido upgrade |
| `credit_transaction` | **Sincroniza** | é ledger de créditos de IA — a mesma coisa que dinheiro pro efeito de confiança. Não pode resetar sozinho |
| `media_item` | **Sincroniza** | é o asset (imagem/vídeo) que o usuário anexou a um post — perder isso é perder trabalho de conteúdo, não só metadado |
| `reference_document` | **Sincroniza** | documento de referência que alimenta a IA (tom de voz, casos, etc.) — reintroduzir manualmente a cada F5 é fricção que não devia existir |
| `subscription` | **Sincroniza** | é o estado do plano contratado; se ficar local, um F5 pode fazer o usuário parecer sem plano ativo |
| `post_engagement` | **Sincroniza** | dado que o usuário digitou à mão (é autorreportado, `ssi.ts`) — perder é baixo custo técnico, mas o usuário reclama de ter que digitar de novo |
| `audit_event` | **Sincroniza** | é log de auditoria — existe justamente para não desaparecer. Ficar só local anula o propósito dele |
| `integration_connection` (escrita) | **Fora do outbox genérico, por desenho** | já lê ao vivo do servidor (`store.ts:1252-1259`); a escrita acontece só via o fluxo OAuth (`linkedinConnect.ts`) com guarda de CSRF/replay própria do `oauth_state`. Meter isto no outbox genérico quebraria essa guarda — fica como está, é sync "real", só que fora do mecanismo padrão |
| `story_suggestion` | **Local por desenho** | é sugestão descartável da IA antes de virar rascunho de verdade; perder e regenerar custa um clique, não dado |
| `content_gate_result` | **Local por desenho** | é resultado de um cálculo determinístico (RF-03) sobre um `content_item` que já existe — recalcula-se a qualquer momento a partir do conteúdo real, guardar é cache, não fonte de verdade |

### Entidades que precisam de mapeamento antes de sincronizar

`credit_transaction`, `post_engagement` e `reference_document` **não estão** em
`packages/sync/src/map.ts` (`ENTITY_TABLES`, 17 entradas hoje). Pra estas três, "sincronizar"
não é só ligar `enqueue` — é primeiro existir a tabela-alvo (se ainda não existir), a entrada
no `ENTITY_TABLES` e o contrato de payload (`toDbRow`/`fromDbRow`). Isso é trabalho maior que
as outras (`billing_request`, `media_item`, `subscription`, `audit_event`), que **podem já
estar mapeadas** — confirmar contra o `map.ts` atual antes de estimar a Fase 4, não assumir.

### Aviso de proveniência

Como as duas únicas entidades que ficam locais (`story_suggestion`, `content_gate_result`) são
dado derivado e recalculável, não é necessário aviso de proveniência visível ao usuário — não
há "perda" no sentido que preocupa (não é conteúdo que ele criou e não pode recuperar). Se no
futuro alguma outra entidade for classificada como local-por-desenho, aí sim precisa do aviso
que a arquitetura §10 recomendou.

### Onde a decisão fica escrita

Um comentário por entidade em `packages/sync/src/map.ts` (formato sugerido: `// SYNC` ou
`// LOCAL-BY-DESIGN: <razão em 1 linha>` ao lado de cada entrada do `ENTITY_TABLES`, e uma nota
separada para as 3 entidades ainda não mapeadas explicando que precisam de tabela+contrato
antes do enqueue). Reforçar com uma linha no `docs/adr/0001-persistencia-cloud-first.md`
apontando esta matriz como o desdobramento prático da decisão.

### Critério de aceite (herdado do plano v2, Fase 4)

`keyword_profiles` editado num dispositivo aparece corretamente no outro após login. Cada
entidade da lista acima tem decisão explícita e documentada — nenhuma fica em limbo silencioso.
`billing_request`/`credit_transaction`/`media_item`/`reference_document`/`subscription`/
`post_engagement`/`audit_event` ganham `enqueue` + entram no `hydrateFromCloud` (as três sem
mapeamento, só depois do trabalho de tabela/contrato existir).

## Efeito sobre o WP-03

O conjunto de tabelas hidratadas deixa de ser 7 e passa a ser potencialmente 7 + 7 (as
sincronizadas nesta decisão, menos as 3 que ainda precisam de mapeamento antes). O WP-03 tem
de decidir paginação/aviso de truncamento já contando com esse número maior de SELECTs
paralelos no arranque, não com os 7 de hoje.

## Implementation Notes (2026-09-13)

Executado e validado em código e testes automatizados:

1. **Mapeamento `@ghost/sync` (`packages/sync/src/map.ts`)**:
   - `ENTITY_TABLES` atualizado de 17 para 20 entradas com a inclusão de `credit_transaction`, `post_engagement` e `reference_document`.
   - Cada entrada etiquetada com `// SYNC` ou `// LOCAL-BY-DESIGN: <razão>`.
   - Implementadas as conversões bidirecionais `toDbRow` e `fromDbRow`, com tratamento específico para `repliedWithin90min` ↔ `replied_within_90min`.
2. **Ciclo Outbox (`store.ts`)**:
   - `enqueue` ativado nos pontos de escrita de `billing_request`, `media_item`, `reference_document`, `post_engagement`, `credit_transaction`, e `audit_event`.
   - Métodos de hidratação adicionados ao `AppStore` / `MemoryStore` para todas as entidades persistidas.
3. **Ciclo Pull (`authService.ts`)**:
   - `hydrateFromCloud` expandido de 7 para 15 consultas paralelas (`Promise.allSettled`), fechando o bug **F4** (`keyword_profiles` agora entra na hidratação e não é sobrescrito no login).
4. **Migração Supabase (`20260913120000_credit_transactions_sync_policy.sql`)**:
   - Criada localmente a migração que adiciona policies de `INSERT` e `UPDATE` (`is_workspace_member`) na tabela `credit_transactions`, necessária para suportar o upsert do outbox.
   - **Pendente de aplicação remota**: A migração está criada em disco local e aguarda autorização explícita do operador antes de ser proposta em produção no projeto `grpxjyubijnueirmoinp`.
5. **Idempotência `credit_transaction` (resolvida)**:
   - `deductCredits` no `store.ts` gera `clientOperationId: crypto.randomUUID()` por operação e inclui-o no payload do `enqueue`.
   - O `SyncEngine` (`sync.ts`) deteta `entity === "credit_transaction"` e faz `upsert` com `onConflict: "client_operation_id"` em vez de `"id"`.
   - A migração `20260913120000` adiciona `client_operation_id UUID UNIQUE` na tabela `credit_transactions` com índice parcial.
   - **Cadeia completa**: store → outbox → SyncEngine → Postgres UNIQUE. Retries da mesma entrada de outbox convergem para UPDATE, não INSERT duplicado.
   - **Limitação aceite**: cada chamada a `deductCredits` gera um par novo `id` + `clientOperationId`. Isto protege contra reenvio no outbox, mas **não** protege contra dupla chamada da UI com UUIDs diferentes, nem possui lock distribuído atómico de saldo.