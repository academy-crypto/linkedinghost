# Recomendações de Correção — Ghost Profile LinkedIn

**Data:** 2026-08-31  
**Base:** `docs/auditoria-2026-08-31-relatorio.md` (achados L1, G1, CE1, A1, CO1, DC1-5, etc.)  
**Princípio:** cada correção identifica o achado (ID), o comportamento atual, o esperado, o impacto, e os ficheiros a tocar. Todas devem ter teste que falha primeiro (TDD) e typecheck/lint/test verdes no fim.

---

## Fase 1 — Correções Críticas (bloqueiam funcionamento/confiança)

> Estado: ✅ R1, R2, R3, R4 executadas (2026-08-31). ⬜ R5 pendente (requer sessão real + rede).

### R1. Migration `integration_connections` com `oauth_state` + `code_verifier`  ·  [L1] · **Crítico**  ·  ✅ Executada

- **Atual:** Edge Function `linkedin-oauth-callback/index.ts:63,107-108` consulta/grava `oauth_state` e `code_verifier`, mas a migration `20260107000000_remaining_entities.sql:129-141` não cria essas colunas. Em produção, a Edge Function crasha (coluna inexistente).
- **Esperado:** as colunas existem, o fluxo OAuth completo funciona.
- **Correção:** nova migration `supabase/migrations/<ts>_integration_connections_oauth_state.sql`:
  ```sql
  alter table public.integration_connections
    add column oauth_state text,
    add column code_verifier text;
  create index integration_connections_state_idx on public.integration_connections (oauth_state) where oauth_state is not null;
  ```
- **Ficheiros:** `supabase/migrations/<nova>`.
- **Teste:** atualizar `rls.test.sql` (plan 30→32) com insert + query por `oauth_state` como membro e não-membro.

### R2. Gate: implementar `no_employer_reference` + GATE_VERSION 0.2.0  ·  [G1, G3, DC1] · **Crítico**  ·  ✅ Executada

- **Atual:** `GATE_VERSION = "0.1.0"` (gate.ts:13); 7 checks; sem `employerReferenceLevel`/`blockedEmployerNames` no `GateInput`. PRD v1.2 A5 declara o check como entregue (progress-log.md:612-613).
- **Esperado:** 8 checks, GATE_VERSION 0.2.0, check `no_employer_reference` bloqueante quando o nível de referência ao empregador proíbe (nomes de empregador bloqueados ou texto a referenciar empregador em conteúdo público).
- **Correção (gate.ts):**
  1. `export const GATE_VERSION = "0.2.0";`
  2. `GateInput` ganha `employerReferenceLevel?: "explicit" | "implicit" | "none"` (default) e `blockedEmployerNames?: string[]`.
  3. Novo check `no_employer_reference` (chave adicionada a `GateCheckKeySchema` em `gate.ts`/`entities/gate.ts`): falha se `blockedEmployerNames` aparecer no texto.
  4. `GATE_VERSION` também no `entities/gate.ts` default (`buildGateResult`) para paridade.
- **Ficheiros:** `packages/domain/src/gate/gate.ts`, `packages/domain/src/entities/gate.ts`.
- **Teste:** 1 teste novo (check falha com nome bloqueado; passa sem) + atualizar contagem de checks em testes existentes que dependem de 7.
- **Compatibilidade:** campo opcional no `GateInput` para não quebrar `generate.ts`/`store.ts`/`generateAi.ts` (default "none").

### R3. content-engine: `buildBody` com CTA + hashtags no body  ·  [CE1, DC2] · **Crítico**  ·  ✅ Executada

- **Atual:** `generate.ts:136` monta `body` só com hook+development+conclusion. As 4 telas renderizam `item.body`; `publishService` publica `item.body`. CTA e hashtags nunca chegam ao utilizador/publicação.
- **Esperado:** o body final inclui CTA (pergunta) e hashtags; o gate continua a validar `cta` e `hashtags` corretamente (o check `max_hashtags` já conta inline no body).
- **Correção (generate.ts):**
  1. Criar helper `buildBody({ hook, development, conclusion, cta, hashtags })` que concatena com `\n\n` e junta hashtags no fim.
  2. Usá-lo em `baseItem()` e na reconstrução do loop de correção (manter `applyRedaction` aplicado ao CTA também).
- **Ficheiro:** `packages/content-engine/src/generate.ts`.
- **Teste:** 1 teste novo — body contém CTA e hashtags; corpo regenerado no loop também.
- **Nota:** atualizar o progress-log (T6.1.3 tinha sido declarado, foi revertido).

### R4. Concierge: persistir rascunhos gerados  ·  [CO1] · **Crítico**  ·  ✅ Executada

- **Atual:** `ConciergePage.tsx:39-63` chama `generateConciergePackage` e mostra o resultado, mas nunca chama `store.saveDraft()`. Os rascunhos aprovados não aparecem no Dashboard.
- **Esperado:** rascunhos do pacote são guardados na store (via `saveDraft`) e aparecem no Dashboard/Conteúdos.
- **Correção (ConciergePage.tsx):** após `setPkg(result)`, iterar `result.drafts` com `store.saveDraft(d)` (guardando gate + item). Considerar persistir também no `concierge` module (opcional: devolver ids).
- **Ficheiro:** `apps/desktop/src/ConciergePage.tsx`.
- **Teste:** componente ou helper — verificar que `saveDraft` é chamado uma vez por rascunho do pacote.

### R5. Bridge cliente → Edge Function ai-gateway (IA real)  ·  [A1, DC4, P1] · **Crítico**  ·  ✅ Executada

- **Atual:** o desktop nunca chama `/functions/v1/ai-gateway`; `generateDraftWithAI` e `coachMaturityWithAI` usam `MockProvider` local. Provedor real inacessível.
- **Esperado:** quando há sessão Supabase (`user.accessToken`) e credenciais, o cliente invoca a Edge Function com o JWT; senão cai em mock (offline).
- **Correção:**
  1. Novo `apps/desktop/src/lib/aiGatewayClient.ts`: `callAiGateway({ accessToken, workspaceId, operation, variables, idempotencyKey })` faz `fetch(`${SUPABASE_URL}/functions/v1/ai-gateway`, { Authorization: Bearer ... })` e devolve `{ text, runId, promptVersion }`.
  2. `ProviderFactory` que usa esse client quando `user?.accessToken` existe; senão MockProvider.
  3. Passar `user`/`accessToken` a `generateDraftWithAI` e `coachMaturityWithAI` (via store ou argumento).
- **Ficheiros:** `apps/desktop/src/lib/aiGatewayClient.ts` (novo), `generateAi.ts`, `maturityCoach.ts`.
- **Teste:** unit com fake fetch (200 → texto; 401 → fallback).
- **Nota:** sem `VITE_SUPABASE_URL` configurado, o fluxo continua offline (não regride o demo).

---

## Fase 2 — Correções Altas (afetam funcionamento/integração central)

> Estado: ✅ R6, R7, R8, R9, R10, R11 executadas (2026-08-31). ✅ R12 executada (2026-09-12, WP-01).

### R6. `validateWriting` no fluxo de geração offline + gate  ·  [G2, CE3] · **Alto**  ·  ✅ Executada

- **Atual:** `generateFirstDraft` só corre `runGate`; `validateWriting` (banned words/transitions/punctuation) nunca é chamado no gerador offline. `generateWithValidation.ts` existe mas nunca é usado.
- **Esperado:** todo texto gerado (offline e IA) passa por `validateWriting`; violações bloqueantes são reportadas/regeneradas.
- **Correção:** em `generate.ts`, após montar o draft e antes de devolver, correr `validateWriting(body, "post")` e incluir violações bloqueantes no `gateResult` (ou devolvê-las no `GeneratedDraft`). Alternativa mínima: ligar `generateWithValidation` ao caminho IA.
- **Ficheiros:** `packages/content-engine/src/generate.ts`, opcional `apps/desktop/src/lib/generateAi.ts`.
- **Teste:** gerar texto com travessão/palavra banida → detetado.

### R7. `source: "template_offline"` para o gerador offline  ·  [CE2, DC3, LS2] · **Alto**  ·  ✅ Executada

- **Atual:** `generate.ts:141` usa `source: "ai_generated"` para templates determinísticos; `SourceBadge` mostra "✨ Gerado por IA". Domain enum só tem `ai_generated|user_written`.
- **Esperado:** gerador offline usa `template_offline`; badge mostra "⚙️ Gerado offline"; enum alinhado.
- **Correção:**
  1. `packages/domain/src/entities/content.ts`: `source` enum → `["ai_generated", "template_offline", "user_written"]`.
  2. `generate.ts:141` → `source: "template_offline"`.
  3. `SourceBadge.tsx` → ramo para `template_offline` (⚙️ Gerado offline), mantendo os outros dois.
- **Ficheiros:** `content.ts`, `generate.ts`, `SourceBadge.tsx`.
- **Teste:** source correto no item gerado; badge renderiza para os 3 valores.

### R8. Exportar `engagement` e `networking` do barrel do domain  ·  [EN1, EN2] · **Alto**  ·  ✅ Executada

- **Atual:** `domain/src/index.ts` não exporta `engagement` nem `networking`; `weightedScore`/`approachGuard` inacessíveis via `@ghost/domain`.
- **Correção:** adicionar `export * from "./engagement/index.js";` e `export * from "./networking/index.js";` em `domain/src/index.ts`. Verificar que os índices desses módulos exportam tudo.
- **Ficheiro:** `packages/domain/src/index.ts`.
- **Teste:** typecheck + 1 teste importa `weightedScore`/`canRequestConnection` de `@ghost/domain`.

### R9. Dashboard: score ponderado + diagnóstico (RF-3.1)  ·  [D1] · **Alto**  ·  ✅ Executada

- **Atual:** `EngagementSummary` (DashboardPage.tsx:221-230) mostra likes/comments/shares brutos; `weightedScore` nunca usado.
- **Esperado:** por post publicado, mostra score ponderado (fórmula documentada) + contadores.
- **Correção:** em `EngagementSummary`, usar `weightedScore(e)` e `SCORE_FORMULA` para legenda; mostrar diagnóstico (ex: "responde a comentários ≤90min para ×2.3").
- **Ficheiro:** `apps/desktop/src/DashboardPage.tsx`.
- **Teste:** unit — resumo com score ponderado calculado.

### R10. ContactsPage: UI para tier, connectionPhase, lastDMAt, commentActivityStartedAt  ·  [C1] · **Alto**  ·  ✅ Executada

- **Atual:** 5 campos RF-4.1 no schema/store/testes mas sem UI.
- **Esperado:** na criação/edição de contacto, o utilizador pode definir tier (1-3), fase (observing→relationship), datas de último DM e início de atividade de comentário.
- **Correção (ContactsPage.tsx):** adicionar selects/inputs e passar os valores no `upsertContact`; mostrar tier/phase na lista.
- **Ficheiro:** `apps/desktop/src/ContactsPage.tsx`.
- **Teste:** unit/component — contacto criado com tier/phase persistidos e visíveis.

### R11. CalendarPage: aviso honesto no toggle IA (sem provedor)  ·  [CA1] · **Alto**  ·  ✅ Executada

- **Atual:** toggle "Gerar com IA" com `MockProvider` produz texto mock rotulado "Gerado por IA".
- **Esperado:** quando não há provedor real/sessão cloud, o toggle fica desativado com aviso, ou a geração mostra "modo offline" sem rótulo de IA.
- **Correção:** no `handleGenerate` (CalendarPage.tsx), se a factory for Mock, mostrar aviso "Provedor de IA não configurado — a usar motor offline" e não marcar como `ai_generated`.
- **Ficheiro:** `apps/desktop/src/CalendarPage.tsx`, opcional `generateAi.ts`.

### R12. Atualizar `ai_runs` operation check na migration (Fase B)  ·  [A3] · **Alto**  ·  ✅ Executada (WP-01, 2026-09-12)

- **Atual:** `20260107000000_remaining_entities.sql:90-93` só permite 5 operações; domain tem 11.
- **Correção aplicada:** migração `20260912000000_ai_runs_operation_check_fix.sql` — drop do constraint antigo (`20260901000000_security_hardening.sql:31-40`, 11 ops) e add do novo com 14 operações (incluindo `generate_headline`, `generate_about`, `generate_hashtags`). A ordem de inserção na Edge Function foi também invertida: o run é registado com `status: 'running'` **antes** de chamar o provedor LLM, e atualizado para `succeeded`/`failed` depois. Teste de contrato em `packages/ai-gateway/test/edge-function-contract.test.ts:136-163` verifica automaticamente que todas as operações do domínio cabem no CHECK.
- **Prova de runtime:** geração real de headline e post via Edge Function confirmada em 13/09/2026 (chave Groq rotacionada, `AI_MODEL` atualizado).

---

## Fase 3 — Correções Médias

### R13. Não contar posts demo na maturidade  ·  [PB1] · Médio  ·  ✅ Executada

- **Correção:** quando `demo: true`, `updateContentStatus` para `published` deve distinguir `publishedAt` real vs demo, ou o computeMaturity deve filtrar itens com `publishedAt` demo. Opção mais simples: não marcar como `published` em demo — usar um status separado ou campo `demoPublished: true` ignorado pelo maturity.
- **Ficheiro:** `publishService.ts`, `store.ts` (updateContentStatus), `maturity/compute.ts` ou `store.computeMaturity`.

### R14. Persistir `linkedinSsiRelevance`  ·  [C2, LS1, LS3] · Médio  ·  ◑ Parcial (migration Supabase ✅; SQLite pendente)

- **Correção:** adicionar coluna `linkedin_ssi_relevance` no SQLite (`schema.ts` + migração incremental) e na migration Supabase `contacts`. ContactRepository deve persistir/ler o campo. Sem isso, o campo é fantasma.

### R15. `toDbRow` sincronizar nulls explicitamente  ·  [LS4] · Médio  ·  ✅ Executada

- **Correção:** em `map.ts:31-37`, permitir enviar nulls quando o payload os tem (ex: opção `includeNulls` ou marcar campos que devem ser limpos). Evitar sobrescrever colunas não presentes.

### R16. Remover fallback keywords no Concierge  ·  [CO2] · Médio  ·  ✅ Executada

- **Correção:** em `concierge/src/index.ts:94`, remover `keywords.length > 0 ? keywords : ["crescimento", "aprendizagem"]` — ou lançar erro claro quando não há keywords (o gate falharia `min_keywords` de qualquer forma).

### R17. `exchangeCodeForToken` só server-side  ·  [L3] · Médio  ·  ✅ Executada

- **Correção:** mover `exchangeCodeForToken` do `packages/linkedin` (que vai para o bundle cliente) para a Edge Function ou um pacote server-only. Manter no cliente apenas `generatePkcePair`/`buildAuthorizeUrl`/`validateCallbackState`.

### R18. providerFromEnv: garantir server-side only  ·  [A4] · Médio  ·  ✅ Executada

- **Correção:** em `providers.ts`, `readEnv()` só deve ler `process.env` quando `typeof window === "undefined"` (ambiente Node/Edge). No browser devolver `{}` incondicionalmente (já acontece na prática, mas reforçar com guarda explícita e comentário de segurança).

---

## Fase 4 — Melhorias Futuras

- **R19.** Botão "Ligar LinkedIn" (SettingsPage) que inicia o fluxo OAuth (requer R1 + redirect_uri configurado)  ·  [L2] · Médio
- **R20.** SettingsPage: campo SSI editável  ·  [S1] · Baixo
- **R21.** ProgressPage: validar SSI inteiro 0-100  ·  [P2] · Baixo
- **R22.** Extrair helper `weekKey` partilhado (Calendar + Concierge)  ·  [CA2] · Baixo
- **R23.** Dashboard: persistir edição do DraftEditor  ·  [D3] · Alto (depende de nova operação updateContent/saveContent)
- **R24.** Sincronizar prompts entre `packages/ai-gateway/src/prompts.ts` e `supabase/functions/ai-gateway/index.ts`  ·  [A2] · Alto (fazer na R5)
- **R25.** UI de networking Fase B (DM cold, follow-up, strategic comment)  ·  [EN3] · Alto (feature nova, planeada separadamente)
- **R26.** Atualizar `docs/progress-log.md` com as divergências corrigidas (DC1-5) e registar esta auditoria.

---

## Ordem de execução recomendada (com dependências)

```
R1 (migration OAuth)          ──► desbloqueia R19 (botão Ligar LinkedIn)
R2 (gate employer ref)        ──► independente
R3 (buildBody)                ──► independente
R4 (Concierge persist)        ──► independente
R5 (bridge IA)                ──► desbloqueia R24 (prompts sync)
R6 (validateWriting offline)  ──► depois de R3 (mesmo ficheiro)
R7 (source template_offline)  ──► depois de R3 (mesmo ficheiro)
R8 (barrel exports)           ──► pré-requisito de R9 (weightedScore)
R9 (dashboard score)          ──► depois de R8
R10 (Contacts UI)             ──► independente
R11 (aviso IA)                ──► depois de R5
R12 (ai_runs check)           ──► independente
R13-R18 (médias)              ──► independentes
```

**Critério de aceitação por correção:** teste que falha primeiro → correção → teste passa → `pnpm typecheck` + `pnpm lint` + `pnpm test` verdes → nota no `docs/progress-log.md`.

**Verificação final (após Fase 1+2):** re-rodar os greps de verificação da auditoria (GATE_VERSION, buildBody, source, functions/v1) e confirmar que as divergências DC1-4 desapareceram.

---

## Adenda de Resolução — 14/09/2026 (pós-WP-01 a WP-07)

Todos os itens desta lista foram executados e provados em produção até 13/09/2026.

| ID | Estado final | Resolução |
|---|---|---|
| R1 | ✅ Executada (08/31) | Migração `20260831000000` aplicada |
| R2 | ✅ Executada (08/31) | `GATE_VERSION = "0.2.0"`, 11 checks (incluindo `no_employer_reference`) |
| R3 | ✅ Executada (08/31) | `buildBody` com CTA + hashtags no body |
| R4 | ✅ Executada (08/31) | `ConciergePage` persiste rascunhos via `store.saveDraft` |
| R5 | ✅ Executada | `aiBridge.ts` ligado; páginas passam `accessToken`; Edge Function `ai-gateway` chamada com fallback rotulado para determinístico quando offline |
| R6 | ✅ Executada (08/31) | `validateWriting` integrado no gerador offline |
| R7 | ✅ Executada (08/31) | `source: "template_offline"`; `SourceBadge` diferencia os 3 valores |
| R8 | ✅ Executada (08/31) | `engagement` e `networking` exportados do barrel |
| R9 | ✅ Executada (08/31) | Score ponderado (`weightedScore`) no `DashboardPage` |
| R10 | ✅ Executada (08/31) | UI de tier/phase/DM dates no `ContactsPage` |
| R11 | ✅ Executada (08/31) | Aviso honesto no toggle IA quando sem provedor real |
| R12 | ✅ Executada (WP-01, 12/09) | Migração `20260912000000` — 14 ops; run inserido antes do LLM; teste de contrato automático |
| R13 | ✅ Executada (08/31) | Posts demo não contam na maturidade |
| R14 | ⚠️ Parcial | Migration Supabase ✅; `local-store` arquivado (ADR-0001 cloud-first) — coluna SQLite não aplicável |
| R15 | ✅ Executada (08/31) | `toDbRow` sincroniza nulls explicitamente |
| R16 | ✅ Executada (08/31) | Fallback de keywords removido do Concierge |
| R17 | ✅ Executada (08/31) | `exchangeCodeForToken` só na Edge Function |
| R18 | ✅ Executada (08/31) | `providerFromEnv` com guarda `typeof window` |
| R19 | ✅ Executada | Botão "Ligar LinkedIn" na SettingsPage inicia fluxo OAuth PKCE |
| R20 | ✅ Executada | Campo SSI editável nas Definições |
| R21 | ✅ Executada | SSI valida inteiro 0-100 |
| R22 | ✅ Executada | Helper `weekKey` extraído e partilhado |
| R23 | ✅ Executada | `DraftEditor` persiste via `updateContent` |
| R24 | ✅ Executada | Prompts correm no servidor via `jsr:@ghost/ai-gateway` (sem duplicação) |
| R25 | ✅ Executada | UI de networking (DM cold, follow-up, strategic comment) |
| R26 | ✅ Executada | `docs/arquitetura-analise-integracoes-2026-09.md` §12 regista resolução F1–F12 |

**Suite de testes em 13/09/2026: 435 testes, 0 falhas, 0 skipped.**