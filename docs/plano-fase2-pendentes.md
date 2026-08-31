# Plano de Implementação — Pontos Pendentes (Fase 2)

**Data:** 2026-08-31
**Origem:** Auditoria completa (`docs/auditoria-2026-08-31-relatorio.md`) + correções Fase 1 executadas (R1-R4, R6-R18 ✅).

---

## Estado de partida

| Estado | Itens |
|--------|-------|
| ✅ Executado (Fase 1) | R1-R4 (críticos), R6-R12 (altos), R13-R18 (médios) |
| ◑ Parcial | R14 — migration Supabase ✅, lado SQLite pendente |
| ⬜ Pendente | R5 (bridge IA), R19-R26 (futuras) |

**Base de qualidade:** 219 testes verdes · typecheck EXIT 0 · lint 0 problemas.

---

## Critério de "Done" comum a todas as tarefas
- [ ] Teste unitário novo (vermelho → verde)
- [ ] `pnpm run typecheck` EXIT 0
- [ ] `pnpm run test` da package afetada EXIT 0
- [ ] Sem regressões na suite global
- [ ] Registo em `docs/progress-log.md`

---

## Tarefas e delegação

| # | Tarefa | Severidade | Package(s) | Agente |
|---|--------|-----------|------------|--------|
| T1 | R14 — persistir `linkedinSsiRelevance` no SQLite | Médio | local-store | A1 |
| T2 | R20+R21 — SSI editável nas Definições + validação inteiro no Progresso | Médio | desktop | A2 |
| T3 | R22 — extrair helper `weekKey` (dedupe CalendarPage/ConciergePage) | Baixo | desktop | A3 |
| T4 | R23 — persistir edição do DraftEditor no Dashboard | Alto | desktop | A4 |
| T5 | R24 — sincronizar prompts entre `packages/ai-gateway` e Edge Function | Médio | ai-gateway, supabase | A5 |
| T6 | R19 — botão "Ligar LinkedIn" (OAuth flow) na UI | Alto | desktop, linkedin | A6 |
| T7 | R25 — UI de networking Fase B (DM, follow-up, comment) | Futuro | desktop, domain | A7 |
| T8 | R5 — bridge cliente → Edge Function ai-gateway (IA real) | Crítico | desktop, ai-gateway | A8 |

---

## Detalhe por tarefa

### T1 · R14 — SQLite `linkedinSsiRelevance` (Agente A1)
- **Ficheiros:** `packages/local-store/src/schema.ts` (contacts ~123-143), `packages/local-store/src/contact-repository.ts`
- **Ação:** adicionar coluna `linkedin_ssi_relevance INTEGER` (nullable, CHECK 0-100) + migração incremental idempotente; ContactRepository deve persistir/ler `linkedinSsiRelevance`.
- **Teste:** round-trip com valor 88; migração v6→v7 idempotente.
- **Dependência:** nenhuma.

### T2 · R20+R21 — SSI nas Definições + validação inteiro (Agente A2)
- **Ficheiros:** `apps/desktop/src/SettingsPage.tsx`, `apps/desktop/src/ProgressPage.tsx`
- **Ação R20:** novo campo numérico "SSI autodeclarado (0-100)" no ecrã Definições, persistido via `computeMaturity({ selfReportedSSI })` ou novo método de prefs.
- **Ação R21:** no ProgressPage, `ssi` input `type=number` + validação de inteiro 0-100 com mensagem de erro (hoje aceita decimais/fora de range).
- **Teste:** helper de validação `parseSsi()` puro; SettingsPage salva e re-lê.

### T3 · R22 — helper `weekKey` (Agente A3)
- **Ficheiros:** `apps/desktop/src/lib/dates.ts` (novo), `CalendarPage.tsx` (linha ~20), `ConciergePage.tsx` (linha ~17)
- **Ação:** extrair `mondayOfWeek(date?)` e `formatWeekKey(date)`; substituir as duas duplicações inline.
- **Teste:** `dates.test.ts` com casos segunda/domingo/viragem de mês.

### T4 · R23 — persistir edição DraftEditor (Agente A4)
- **Ficheiros:** `apps/desktop/src/components/DraftEditor.tsx`, `apps/desktop/src/DashboardPage.tsx`
- **Ação:** hoje o DraftEditor em modo edição NÃO guarda o texto editado — `onChange` não chama `updateContent`. Adicionar callback `onChange` que persiste com debounce via `store.updateContent(item.id, { body })` e atualiza o item no estado.
- **Teste:** store.updateContent com body novo; Dashboard reflete após edição.

### T5 · R24 — sincronizar prompts (Agente A5)
- **Ficheiros:** `packages/ai-gateway/src/prompts.ts`, `supabase/functions/ai-gateway/index.ts`
- **Ação:** o Edge Function tem SYSTEM_PROMPT/hardcoded divergente do cliente (achado A2). Extrair prompts partilhados num único módulo consumível por ambos (ou documentar a divergência como intencional e criar teste de igualdade de invariantes: versões, operações, lista de regras).
- **Teste:** teste que valida as 11 operações + versões batem entre os dois lados.

### T6 · R19 — Botão "Ligar LinkedIn" (Agente A6)
- **Ficheiros:** `apps/desktop/src/SettingsPage.tsx`, `apps/desktop/src/lib/oauth.ts` (novo), `packages/linkedin/src/oauth.ts`
- **Ação:** botão que gera `generatePkcePair()` + `buildAuthorizeUrl()` e abre o popup para o redirect_uri da Edge Function `linkedin-oauth-callback`. Sem credenciais reais, apresentar estado "demo — requer configuração do client_id" (honesto, sem fingir sucesso).
- **Teste:** `oauth.test.ts` — buildAuthorizeUrl com state/verifier; não abre popup sem client_id.

### T7 · R25 — UI networking Fase B (Agente A7)
- **Ficheiros:** `apps/desktop/src/NetworkingPage.tsx` (novo), `App.tsx`, `packages/domain/src/networking/`
- **Ação:** tela com contactos por fase e ações (comentar estrategicamente, DM de follow-up, pós-conexão) ligadas às regras puras `approachGuard` já exportadas. Sem IA real, ações geram texto determinístico.
- **Teste:** teste do approachGuard + render básico (placeholder honesto "sem IA configurada").

### T8 · R5 — bridge IA (Agente A8)
- **Ficheiros:** `apps/desktop/src/lib/aiBridge.ts` (novo), `apps/desktop/src/lib/generateAi.ts`, `.env.example`
- **Ação:** cliente HTTPS para a Edge Function `ai-gateway` (POST /functions/v1/ai-gateway) com `Authorization: Bearer <access_token>`; usar apenas se `VITE_SUPABASE_URL` + sessão real existirem; senão, devolver o fluxo offline existente. **NÃO** colocar segredos no bundle (PLR §4).
- **Teste:** mock fetch — chama a Edge Function com auth; sem env, cai no offline.
- **Bloqueio ambiental:** a rede deste ambiente não tem credenciais (SEC_E_NO_CREDENTIALS) — execução real fica para o utilizador; o código e testes ficam prontos.

---

## Ordem de execução (dependências)
```
T1 (SQLite SSI)      ──► independente
T2 (SSI UI)          ──► depois de T1? não estritamente (MemoryStore já tem prefs); independente
T3 (weekKey helper)  ──► independente
T4 (persist edição)  ──► depois de T3 (mesmo ficheiro? não — Dashboard/DraftEditor) — independente
T5 (prompts sync)    ──► independente
T6 (botão LinkedIn)  ──► depois de T5 (usa barrel linkedin) — independente
T7 (networking UI)   ──► depois de T6? não — usa domain puro — independente
T8 (bridge IA)       ──► último (maior risco; bloqueio ambiental)
```

**Nota de execução:** os subagentes de fundo neste ambiente falharam de forma consistente em rondas anteriores (mensagens finais vazias/truncadas). A estratégia é delegar em paralelo e, se um agente falhar, executar a tarefa diretamente no contexto principal — nunca deixar uma tarefa por fazer por causa do ambiente.

---

## Critérios de aceitação globais
- Suite global ≥ 219 testes (aumenta com os novos)
- `pnpm run typecheck` EXIT 0
- `pnpm run lint` EXIT 0
- Sem outputs demo marcados como reais em nenhuma tela
- progress-log atualizado com a ronda
