# Plano de Implementação — Motor Ghost Profile (PRD v1.2)

**Base:** `docs/PRD-Motor-Ghost-Profile-v1.2.md` (16 fontes SKILL_REFERENCE sintetizadas)
**Estado:** validado — Fase A em implementação
**Processo:** TDD (um teste por critério), build domain → typecheck desktop, code-review por fase antes do commit final.

---

## Convenções transversais (todas as fases)

1. **Import com extensão `.js`** nos imports ESM (padrão do repo).
2. **Entidades novas/estendidas:** schema Zod em `packages/domain/src/entities/*.ts` + export no barrel `index.ts`.
3. **Bump de versões:** `GATE_VERSION`, `MATURITY_VERSION`, `AUDIT_VERSION` (novo), `SCHEMA_VERSION`.
4. **Persistência por entidade** (matriz PRD §11): domain → local-store (tabela+repo) → AppStore/MemoryStore → Supabase migration+RLS → outbox/sync → testes.
5. **A lógica determinística vive em `domain`/`content-engine`, nunca no `ai-gateway`** (PRD princípio 7).
6. **Validação:** `pnpm run typecheck`, `pnpm run lint`, `pnpm run test` (suite global), build do pacote alterado.
7. **Nunca commitar** `SKILL_REFERENCE/` nem `docs/PRD-*` até aprovação (ficheiro de trabalho pessoal).
8. **Documentação:** atualizar `docs/progress-log.md` no fim de cada fase.

---

## Fase A — Fundação (em implementação)

### A1. `writingRules` (RF-1.1) — módulo partilhado em domain
**Ficheiros:**
- `packages/domain/src/writing/rules.ts` (novo): `BANNED_WORDS`, `BANNED_TRANSITIONS`, `BANNED_PUNCTUATION` (travessões `—`/`–`/`- ` no início de linha), `TITLE_CASE_BANNED`, regras por `outputType: post|comment|dm|article`.
- `packages/domain/src/writing/index.ts` (novo): barrel.
- `packages/domain/src/gate/cliches.ts`: consolidar `FORBIDDEN_CLICHES` neste módulo (re-export ou mover) — nunca duplicar listas.
- `packages/domain/src/index.ts`: exportar `writing`.

**Contratos:**
```ts
export type WritingOutputType = "post" | "comment" | "dm" | "article";
export interface WritingViolation { position: number; message: string; blocking: boolean; }
export const BANNED_WORDS: string[];            // robusto, holístico, transformador, ecossistema...
export const BANNED_TRANSITIONS: string[];      // "a verdade é que", "foi aí que percebi"...
export const BANNED_PUNCTUATION: { pattern: RegExp; message: string }[]; // travessões
export const TITLE_CASE_BANNED: ...             // title case → aviso
```

**Testes (TDD, um por regra):** `packages/domain/src/writing/rules.test.ts` — palavra banida detetada, transição detetada, travessão detetado, título title-case sinalizado, regras por outputType (dm não abre com "grato pela conexão").

### A2. `validateWriting` (RF-1.2) — função pura em domain
**Ficheiros:**
- `packages/domain/src/writing/validate.ts` (novo): `validateWriting(text, outputType): WritingViolation[]` (posição + blocking).
- `packages/domain/src/writing/index.ts`: exportar.

**Contratos:**
```ts
export function validateWriting(text: string, outputType: WritingOutputType): WritingViolation[];
```
Bloqueante: palavra banida, travessão, transição proibida. Aviso: título title-case, parágrafos consecutivos com comprimento quase idêntico.

**Testes:** `validateWriting.test.ts` — retorna posição, marca blocking, texto limpo → [].

**Integração de regeneração (ai-gateway):** nova função `generateWithValidation(operation, variables, maxAttempts=2)` em `packages/ai-gateway/src/` que corre o provider, chama `validateWriting` no output, e se houver violação bloqueante re-injeta o feedback no prompt até N tentativas (com MockProvider o loop é determinístico, sem custo de quota — comportamento documentado). Sempre faz `quotaLoader` por chamada (as regenerações contam na quota normal).

### A3. Editor em tempo real (RF-1.3) — UI
**Ficheiro:** `apps/desktop/src/components/DraftEditor.tsx` (ou onde o editor de rascunho viva) — aplicar `validateWriting` com debounce, sublinhando o trecho com `position`.

**Testes:** componente (vitest + testing-library) — violação sublinhada, texto limpo sem marcação.

### A4. Extensão `Contact` (RF-4.1) — full stack
**Ficheiros:**
- `packages/domain/src/entities/contact.ts`: + `tier: 1|2|3` (default 2), `connectionPhase` enum (observing|commenting|connect_requested|connected|relationship, default observing), `lastDMAt: datetime|null`, `commentActivityStartedAt: datetime|null`, `linkedinSsiRelevance?: number`.
- `packages/local-store/src/schema.ts`: `SCHEMA_VERSION = 5`; tabela `contacts` + colunas `tier`, `connection_phase`, `last_dm_at`, `comment_activity_started_at`.
- `packages/local-store/src/repositories.ts`: `ContactRepository` — upsert/list/remove estendidos com os novos campos.
- `apps/desktop/src/lib/store.ts`: `AppStore.upsertContact` tipo estendido + `MemoryStore` default `tier: 2, connectionPhase: "observing"`.
- `supabase/migrations/2026XXXX_contact_tier_phase.sql`: ALTER TABLE + RLS (`is_workspace_member`) + teste pgTAP.

**Testes:** domain (schema), local-store repo (persistência novos campos), desktop store (defaults), rls pgTAP.

### A5. Referência ao empregador no gate (RF-5.1) — blocking
**Ficheiros:**
- `packages/domain/src/entities/gate.ts`: `GateInput` + `employerReferenceLevel: 0|1|2` e lista de nomes proibidos (`blockedEmployerNames: string[]`).
- `packages/domain/src/gate/gate.ts`: novo check `no_employer_reference` (bloqueante) — se `employerReferenceLevel === 0` e texto contém nome do empregador → falha. + `GATE_VERSION = "0.2.0"`.

**Testes:** gate.test.ts — nível 0 com nome do empregador bloqueia; nível 1 com setor permitido passa; `buildGateResult` regista versão 0.2.0.

### A6. Hooks 5 categorias (RF-2.1) + CTA corrigido (RF-2.3)
**Ficheiros:**
- `packages/domain/src/gate/hooks.ts`: `HOOK_STRUCTURES` + `"polarizing_statement"` (afirmação polarizante: marcadores "maioria ainda", "muitos acreditam", "não é sobre X"). Manter `story_open` (taxonomia existente). `detectHookStructure` estendido.
- `packages/domain/src/gate/gate.ts`: mensagem de `hook_present` atualizada; `isCtaSpecific` REMOVE "o que achas"/"o que acha" dos openers aceites (P3).
- `packages/content-engine/src/generate.ts`: `pickHookStructure` + `buildHook` + `buildCta` para o novo tipo (polarizing_statement); `HOOK_STRUCTURES` re-export.
- `packages/domain/src/maturity/compute.ts`: `hook_diversity_3_of_4` mantém-se (lê `hookTypes.size >= 3` — funciona com 4 ou 5 tipos); atualizar mensagem de falha se necessário.

**Testes:** hooks.test.ts (novo tipo detetado), gate.test.ts (CTA "o que achas?" agora falha), generate.test.ts (gera hook polarizante), maturity.test.ts (diversity continua a passar).

### Critério de aceitação Fase A
Nenhum texto gerado passa no gate com: palavra banida, travessão, transição proibida ou menção direta ao empregador (nível 0) em conteúdo público; CTA "o que achas?" é rejeitado; Contact tem tier/phase persistidos. Suite global verde + typecheck/lint/build.

---

## Fase B — Geração (aguarda Fase A)

- **B1. ApproachGuardService (RF-4.2):** `packages/domain/src/networking/approachGuard.ts` — bloqueia convite a Tier 1/2 se `commentActivityStartedAt` < 14 dias. Testes: um por regra.
- **B2. Geradores de mensagem (RF-4.3/4.4):** novas operações ai-gateway `generate_cold_connection`, `generate_follow_up`, `generate_post_connect_dm`, `generate_dm_conversion`, `generate_strategic_comment` — prompts versionados em `prompts.ts` + `AiOperationSchema` + quota + `validateWriting(_, "dm"|"comment")`.
- **B3. Score ponderado + matriz de diagnóstico (RF-3.1/3.2):** extensão `PostEngagement` (`saves`, `longComments`, `repliedWithin90min`); `packages/domain/src/engagement/score.ts` puro (5×/15×/×2.3) + `diagnose.ts` (4 padrões). Persistência full stack.
- **B4. Checklist final (RF-2.3/2.6):** gate expandido (checklist 7→11) + pós-processador de substituição de risco (nível 0/1/2).

---

## Fase C — Diferenciação (aguarda Fase B)

- **C1. SSI 4 componentes (RF-3.3):** schema `ssiComponents {establishBrand, findPeople, engageInsights, buildRelationships}` substitui `selfReportedSSI` (compat: manter `selfReportedSSI` derivado = média? — decisão PRD §10); Onboarding pede 4 inputs; deteção de estagnação via histórico de snapshots.
- **C2. `audit_3_posts` (RF-3.4):** híbrido — Hook/CTA Test determinísticos (reutiliza `hasValidHook`/`isCtaSpecific`), Topic DNA via IA.
- **C3. Banco STAR (RF-4.7) + `upgradePowerVocab`:** catálogo `careerMetrics`/denylist em domain; operação ai-gateway.
- **C4. Simulador entrevista (RF-4.8):** operação multi-turn `interview_simulation`.
- **C5. Classificador de intents (RF-5.3):** híbrido no concierge (mapa keywords + fallback IA).
- **C6. Topic DNA/SSI Multiplier (RF-6.1/6.2/6.3):** `analyze_topic_dna` + tabela de multiplicadores + recomendações Pilar IV.
- **C7. `AUDIT_VERSION`** no `ProfileAudit`; `MATURITY_VERSION` → 0.3.0.

---

## Fase D — Escala (aguarda Fase C)

- **D1. Compliance (RF-5.4):** checklists tipadas + motor de avaliação + relatório SGSI (export markdown/HTML).
- **D2. Motor 1-para-7 (RF-2.4):** operação encadeada (7 chamadas).
- **D3. FollowUpTask + Protocolo 48h (RF-4.5/4.6):** ao marcar `connected`, criar 3 tarefas (0-4h, 4-24h, 24-48h); funil de DM.
- **D4. ProgressSession (RF-3.6):** ficheiro de progresso de sessão.
- **D5. Reach/Engagement + C.A.R.E. + calendário 2:1 (RF-6.4–6.8).**
- **D6. DailyRoutine** (baixa prioridade).

---

## Ordens de execução e dependências

```
A1 → A2 → A3        (writingRules desbloqueia validators e regeneração)
A4 (paralelo)       (Contact — independente do gate)
A5/A6 (depois A1)   (gate usa writingRules p/ checks de travessões/transições)
        ↓
Fase B (A completa) → Fase C (B completa) → Fase D (C completa)
```

---

## Riscos e notas

- **P2 hooks:** manter `hook_diversity_3_of_4` (nome refere limiar "3 de 4", não exclui 5 tipos) — decisão PRD §10.
- **P3 CTA:** a correção do `isCtaSpecific` muda outputs do gerador offline (`buildCta`) — atualizar exemplos nos testes existentes.
- **Regeneração RF-1.2:** com MockProvider o loop é determinístico (sem custo); com provider real, cada tentativa conta na quota.
- **Migrações:** cada fase cria a sua migration numerada; RLS sempre `is_workspace_member`.
- **Perguntas em aberto PRD §10** (padrões matriz, voz simulador, post outlier, critérios maturidade novos) — não bloqueiam Fase A/B; resolver antes da Fase C.
