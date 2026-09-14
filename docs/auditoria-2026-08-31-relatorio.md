# Relatório de Auditoria — Ghost Profile LinkedIn

**Data:** 2026-08-31  
**Auditor:** DeepSeek Harness (Auditor Sénior)  
**Versão do código:** `e5397c1` (master)  
**216 testes unitários declarados · typecheck EXIT 0**

---

## Índice

1. [Estado conhecido verificado](#1-estado-conhecido-verificado)
2. [Achados por módulo/tela](#2-achados-por-módulotela)
3. [Tabela de falhas completa](#3-tabela-de-falhas-completa)
4. [Top 10 Problemas do Sistema](#4-top-10-problemas-do-sistema)
5. [Riscos para Produção](#5-riscos-para-produção)
6. [Riscos de Arquitetura](#6-riscos-de-arquitetura)
7. [Maturidade Final](#7-maturidade-final)

---

## 1. Estado conhecido verificado

| Item | Declarado | Real | Verdicto |
|------|-----------|------|----------|
| OAuth PKCE existe, testes OK | ✅ | Confirmado: `packages/linkedin/src/oauth.ts` | **OK** |
| Nenhum ecrã inicia o fluxo OAuth | ✅ | Confirmado: grep vazio em `apps/desktop/src` | **OK** (gap conhecido) |
| content-engine sem travessão / "foi aí que percebi" | ✅ | Confirmado: `generate.ts` templates limpos | **OK** |
| PublishDialog demo honesto com aviso antes do clique | ✅ | Confirmado: `PublishDialog.tsx:77-83` | **OK** |
| Campos Contact novos (tier, phase, etc.) só no schema | ✅ | Confirmado: `ContactsPage.tsx` sem UI | **OK** |
| ProgressPage consome computeMaturity real | ✅ | Confirmado: `MemoryStore.computeMaturity` | **OK** |
| AI provider real ligado ao fluxo | ❌ | **FALSO**: maturityCoach usa providerFromEnv (browser→MockProvider); generateAi.ts default MockProvider; Edge Function nunca chamada do cliente | **DIVERGÊNCIA** |
| GATE_VERSION 0.2.0 (8 checks) | ❌ | **0.1.0** (7 checks), sem `no_employer_reference`, sem `employerReferenceLevel` | **DIVERGÊNCIA** |
| `buildBody` existe, body inclui CTA+hashtags | ❌ | **NÃO existe**, body = hook+dev+conclusion apenas | **DIVERGÊNCIA** |
| `template_offline` source para gerador offline | ❌ | **NÃO**: domain enum só `ai_generated\|user_written`; generate.ts usa `ai_generated` | **DIVERGÊNCIA** |

---

## 2. Achados por módulo/tela

### 2.1. DashboardPage (`apps/desktop/src/DashboardPage.tsx`)

**Resumo:** Mostra auditoria, último rascunho com gate, conteúdos com engagement. Consome dados reais do MemoryStore. Botão "Publicar" abre PublishDialog com token=undefined (sempre demo).

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| D1 | **Engagement manual mostra métricas brutas, não score ponderado** — PRD v1.2 §2.1 exige "score ponderado e diagnóstico acionável". `weightedScore()` existe em `domain/src/engagement/score.ts` mas NUNCA é chamado na UI. O `EngagementSummary` (linha 221-230) calcula soma bruta. | `DashboardPage.tsx:221-230` vs `score.ts:38-46` | UI não cumpre critério de aceitação do PRD. Score ponderado (RF-3.1) é dead code. | **Alto** |
| D2 | **Publicar é sempre demo** — `token={undefined} // VIA OAuth server-side (futuro)` (linha 152). Comentário "futuro" desde Fase 4. O PublishDialog devolve `success: true, demo: true` → `onPublished` marca como `published` → alimenta maturidade. | `DashboardPage.tsx:152`, `publishService.ts:40-47` | Nenhum post sai realmente para LinkedIn. Maturity conta posts simulados como publicados. | **Alto** |
| D3 | **Rascunho editado** (`DraftEditor`) tem validação `validateWriting` mas o texto editado nunca é guardado — o `onChange` do `DraftEditor` (linha 126) não tem callback que persista. | `DashboardPage.tsx:126-130` | Edição é visual-only; qualquer alteração perde-se ao recarregar. | **Alto** |

### 2.2. ProgressPage (`apps/desktop/src/ProgressPage.tsx`)

**Resumo:** Mostra cálculo de maturidade real, métricas contínuas, timeline de snapshots, coaching por IA (sempre determinístico no browser). Funciona bem para o que faz.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| P1 | **Coaching por IA é SEMPRE determinístico no browser** — `coachMaturityWithAI` default `providerFromEnv()` (linha 43). `readEnv()` no browser devolve `{}` (process inexistente), logo MockProvider → fallback. A Edge Function real nunca é contactada. | `maturityCoach.ts:43,51-52` vs `providers.ts:97-102` | Funcionalidade "Coaching por IA" nunca usa IA real. Sempre fallback determinístico. | **Alto** |
| P2 | **SSI input não valida que é número inteiro** — aceita "1.5" (não é SSI válido que é 0-100 inteiro) | `ProgressPage.tsx:270-279` | UX: utilizador pode submeter SSI inválido sem aviso | **Baixo** |

### 2.3. ContactsPage (`apps/desktop/src/ContactsPage.tsx`)

**Resumo:** CRM básico com nome, empresa, função, tags, prioridade. Criação e remoção funcionais.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| C1 | **5 campos do Contact sem UI: tier, connectionPhase, lastDMAt, commentActivityStartedAt, linkedinSsiRelevance** — existem no schema (RF-4.1), no MemoryStore (store.ts:432-437), nos testes, mas **NÃO** na tela de contactos. | `ContactsPage.tsx:1-138` — só name, company, role, tags, priority | Schema promete CRM rico (tier, fase de relação, DM tracking) que a UI não expõe. Metade da funcionalidade Fase A/PRD v1.2 é invisível. | **Alto** |
| C2 | **linkedinSsiRelevance não é persistido em lado nenhum** — campo existe no tipo Contact (contact.ts:47) mas ausente do SQLite schema (`schema.ts:123-143`) e das migrations Supabase. | `contact.ts:47` vs `schema.ts:123-143` vs migrations | Campo fantasma: está no domínio, nunca é guardado em BD. | **Médio** |

### 2.4. CalendarPage (`apps/desktop/src/CalendarPage.tsx`)

**Resumo:** Sugestões de temas, toggle IA/offline, geração com gate. Usa dados reais.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| CA1 | **Toggle "Gerar com IA" produz texto mock** — `generateDraftWithAI` default `() => new MockProvider()` (generateAi.ts:45). Resultado: `"[resposta mock] Tema: ..."` — texto visivelmente falso, mas o item é marcado como `source: "ai_generated"` (badge "✨ Gerado por IA"). | `generateAi.ts:45,84` | Utilizador que ativa IA vê texto mock e pensa que é IA real. Honestidade UX violada. | **Alto** |
| CA2 | **weekKey duplicado com ConciergePage** — lógica para calcular segunda-feira duplicada (CalendarPage:20-26, ConciergePage:17-23) com diferenças subtis. | `CalendarPage.tsx:20-26` vs `ConciergePage.tsx:17-23` | Manutenção: uma das duas pode divergir, produzindo semanas diferentes no mesmo dia. | **Baixo** |

### 2.5. ConciergePage (`apps/desktop/src/ConciergePage.tsx`)

**Resumo:** Gera pacote mensal com auditoria, calendário, rascunhos. Usa `generateConciergePackage` (puro, offline).

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| CO1 | **Concierge nunca persiste rascunhos gerados** — `generateConciergePackage` devolve objetos em memória, mas a UI (ConciergePage.tsx) nunca chama `store.saveDraft()`. Rascunhos aprovados não são guardados. | `ConciergePage.tsx:39-63` — chama generateConciergePackage, mostra resultado, mas nunca persiste | Utilizador vê rascunhos aprovados no Concierge que não aparecem no Dashboard. Fluxo quebrado. | **Crítico** |
| CO2 | **Concierge usa keywords "crescimento", "aprendizagem" como fallback** — se keywordProfile estiver vazio (linha 94). Bug T6.1.2 corrigido para o onboarding mas reintroduzido aqui. | `concierge/src/index.ts:94` | Regressão: fallback de palavras soltas em vez de keywords reais. | **Médio** |

### 2.6. SettingsPage (`apps/desktop/src/SettingsPage.tsx`)

**Resumo:** Edição de conta, redação, keywords, biblioteca de referência. Funcional.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| S1 | **Sem definição de linkedinSsiRelevance nas definições** — o SSI é pedido no onboarding mas não pode ser editado nas Definições. | `SettingsPage.tsx:1-307` — sem campo SSI | Utilizador que quer atualizar SSI sem refazer onboarding não consegue. | **Baixo** |

### 2.7. PublishDialog / publishService

**Resumo:** Confirmação RF-05, modo demo honesto.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| PB1 | **publishService devolve success: true em demo** — com `success: true, demo: true, id: "demo-<itemId>"`, o PublishDialog chama `onPublished(item.id)`, que marca o item como `published` com `publishedAt`. A maturidade conta-o como post real. | `publishService.ts:40-47`, `PublishDialog.tsx:40-43`, `store.ts:389-393` | Métricas de cadência infladas artificialmente por posts que nunca saíram. | **Médio** |

### 2.8. Gate (`packages/domain/src/gate/gate.ts`)

**Resumo:** Validação de conteúdo com 7 checks. GATE_VERSION = "0.1.0".

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| G1 | **GATE_VERSION = "0.1.0"** (declarado 0.2.0 no progress-log) — 7 checks, sem `no_employer_reference`. `GateInput` sem `employerReferenceLevel`/`blockedEmployerNames`. PRD v1.2 A5 exige este check (empregador não referenciado). | `gate.ts:13`, `gate.ts:142-237` (7 checks), `progress-log.md:612-613` | Documentação declara como feito o que não está implementado. Regra de negócio (empregador) não é validada. | **Crítico** |
| G2 | **writing module (validateWriting) NUNCA é chamado no fluxo de geração** — `generateFirstDraft` (generate.ts) chama `runGate` mas NUNCA chama `validateWriting`. O `ai-gateway` `generateWithValidation.ts` chama, mas nunca é usado. | `generate.ts:163-168` (só runGate), `validate.ts:57-133` (existe) | Palavras banidas, travessões e transições proibidas não são detetadas no gerador offline. | **Alto** |
| G3 | **GateCheckKeySchema (gate.ts) não inclui as writing rules** — o enum tem 7 keys (hook_present, three_acts, min_keywords, cta_specific, max_hashtags, no_redaction_terms, no_forbidden_cliches). Não inclui checks para palavras banidas, travessões ou transições. | `gate.ts:6-14` | Lacuna de validação: o gate não valida writing rules — apenas clichês. | **Alto** |

### 2.9. content-engine (`packages/content-engine/src/generate.ts`)

**Resumo:** Gerador offline determinístico com templates. Usa `runGate` para validar.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| CE1 | **Body sem CTA e sem hashtags** — `body = \`${hook}\n\n${development}\n\n${conclusion}\`` (linha 136). CTA e hashtags são campos separados, nunca incluídos no body. As 4 telas renderizam só `item.body`. O CTA/hashtags estão perdidos. | `generate.ts:136`, `OnboardingPage.tsx:110`, `DashboardPage.tsx:138`, `CalendarPage.tsx:143`, `ConciergePage.tsx:159` | Posts publicados via `publishService` (usa `item.body`) não têm CTA nem hashtags. | **Crítico** |
| CE2 | **source: "ai_generated" para gerador offline** — o template determinístico rotula-se como "✨ Gerado por IA". Domain enum não tem `template_offline`. | `generate.ts:141`, `SourceBadge.tsx:9-12`, `content.ts:57` | Mentira por omissão: utilizador vê "Gerado por IA" num conteúdo que é só template. | **Alto** |
| CE3 | **validateWriting nunca chamado no gerador offline** — `generateFirstDraft` não valida as writing rules após gerar. | `generate.ts:116-219` — só runGate | Travessões, palavras banidas e transições proibidas não são detetadas. | **Alto** |

### 2.10. AI Gateway (`packages/ai-gateway/`, `supabase/functions/ai-gateway/`)

**Resumo:** Módulo cliente (AiGateway) + Edge Function (server-side). Dois sistemas separados que nunca comunicam.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| A1 | **Edge Function nunca é chamada do cliente** — `apps/desktop/src/` não tem nenhum `fetch` para `/functions/v1/ai-gateway`. O `generateDraftWithAI` e `maturityCoach` usam `AiGateway` local com `MockProvider`. | `grep: functions/v1 em apps/desktop → 0 resultados`, `generateAi.ts:45-48`, `maturityCoach.ts:51-52` | O provedor real (OpenAICompatibleProvider) é inacessível da UI. Toda a geração IA no cliente é mock. | **Crítico** |
| A2 | **AiGateway Edge Function e cliente discordam no contrato** — Edge Function (server) usa `SYSTEM_PROMPT` hardcoded e `userPrompt` genérico; cliente usa `buildMessages` com prompts versionados. Edge Function ignora os prompts do cliente. | `gateway.ts:67` (buildMessages) vs `supabase/functions/ai-gateway/index.ts:29-31,114-116` | A Edge Function não usa o sistema de prompts versionados do domínio. | **Alto** |
| A3 | **AiRun check constraint desatualizada** — Supabase migration `ai_runs` `operation` check só permite 5 operações (Fase 3). Domain `AiOperationSchema` tem 11 operações (Fase B + maturity_coaching). | `20260107000000_remaining_entities.sql:90-93` vs `ai.ts:3-15` | Sync de Fase B AiRuns falharia no Supabase por violação do check. | **Alto** |
| A4 | **providerFromEnv expõe chave se process.env estiver definido** — `readEnv()` (providers.ts:97-102) lê `process.env` diretamente. Em Vite, `process.env` não existe no browser, mas se houver polyfill, a chave pode ser exposta no bundle. | `providers.ts:97-102,109-116` | Potencial exposição de chave API (violação PLR §4). | **Médio** |

### 2.11. LinkedIn OAuth + Edge Function

**Resumo:** Módulo OAuth PKCE completo + Edge Function server-side. Nenhum ecrã da app inicia o fluxo.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| L1 | **Edge Function linkedin-oauth-callback consulta colunas que NÃO EXISTEM** — `integration_connections` migration (20260107) não tem `oauth_state` nem `code_verifier`. A Edge Function faz `select("id, workspace_id, oauth_state, code_verifier, token_ref")` e `update({oauth_state: null, code_verifier: null})`. | `20260107000000_remaining_entities.sql:129-141` vs `linkedin-oauth-callback/index.ts:63,107-108` | A Edge Function **não funciona** em produção. O Fluxo OAuth completo está quebrado. | **Crítico** |
| L2 | **Nenhuma UI inicia o fluxo OAuth** — `grep: oauth|authorizeUrl|PKCE|pkce` em `apps/desktop/src/` → 0 resultados. SettingsPage não tem botão "Ligar LinkedIn". | `grep:apps/desktop → 0`, `SettingsPage.tsx:1-307` | LinkedIn não pode ser ligado. OAuth é dead code. | **Alto** |
| L3 | **`exchangeCodeForToken` roda no CLIENTE** — `oauth.ts:54-83` faz `fetch(OAUTH_TOKEN_URL)` com `POST`. A função está no bundle do cliente. | `oauth.ts:54-83` | Embora PKCE não precise de secret, a função no cliente permite abuso. | **Médio** |

### 2.12. Local-store + Supabase divergências

**Resumo:** SQLite local e Supabase deveriam ter schema equivalente. Há divergências.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| LS1 | **linkedinSsiRelevance não existe em nenhuma BD** — campo no Contact entity mas ausente em SQLite schema.ts e em todas as migrations Supabase. | `contact.ts:47` vs `schema.ts:123-143` vs migrations | Campo fantasma: nunca persistido. | **Médio** |
| LS2 | **Supabase content_items source check inclui 'template_offline' que o domínio não tem** — Supabase permite `'ai_generated','template_offline','user_written'` mas domain enum só `'ai_generated','user_written'`. | `20260106000000_content_and_gate.sql:23` vs `content.ts:57` | Sync de um item com `template_offline` falharia no domain. | **Médio** |
| LS3 | **Supabase contacts não tem `linkedin_ssi_relevance`** — nem na migration base, nem na priority, nem na tier_phase. | `20260107...`, `20260108...`, `20260830...` | Campo existe no tipo mas não na BD. | **Médio** |
| LS4 | **syncService toDbRow omite null/undefined** — `map.ts:34-35` ignora valores null. Campos definidos como null (ex: `lastDMAt: null`) não são enviados na sync. | `map.ts:31-37` | Se um contacto tinha lastDMAt e é limpo para null, a cloud nunca recebe o null. | **Médio** |

### 2.13. Engagement + Networking módulos mortos

**Resumo:** Vários módulos existem como ficheiros mas não são exportados do barrel nem usados na UI.

**Achados:**

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| EN1 | **engagement/index.ts NÃO exportado do domain barrel** — `domain/src/index.ts` exporta entities, personas, gate, maturity, writing. **Não exporta** engagement (score, diagnose) nem networking. | `domain/src/index.ts:1-23` — só 5 export groups | `weightedScore`, `WEIGHTS`, `SCORE_FORMULA` existem mas são inacessíveis por `import from "@ghost/domain"`. | **Alto** |
| EN2 | **networking/approachGuard NÃO exportado do domain barrel** — módulo inteiro (RF-4.2) é morto. | `domain/src/index.ts:1-23` | Parasitagem Ética (RF-4.2) não é aplicável. | **Alto** |
| EN3 | **Nenhuma UI usa generate_cold_connection, generate_follow_up, generate_strategic_comment, generate_post_connect_dm, generate_dm_conversion** — 5 operações Fase B com prompts completos mas sem UI. | `grep: apps/desktop → 0`, `prompts.ts:56-85` | Fase B inteira (networking) é UI-less. | **Alto** |

### 2.14. docs vs código — divergências

| ID | Problema | Evidência | Impacto | Severidade |
|----|----------|-----------|---------|------------|
| DC1 | **progress-log: GATE_VERSION 0.2.0 (8 checks)** — código: 0.1.0 (7 checks) | `progress-log.md:612-613` vs `gate.ts:13` | Documentação promete o que não está implementado. | **Crítico** |
| DC2 | **progress-log: buildBody helper + body com CTA/hashtags** — código: sem buildBody, body sem CTA/hashtags | `progress-log.md:300-302` vs `generate.ts:136` | Bug reintroduzido (T6.1.3 revertido). Posts sem CTA/hashtags. | **Crítico** |
| DC3 | **progress-log: source = "template_offline" (T6.1.4)** — código: source = "ai_generated" | `progress-log.md:303-305` vs `generate.ts:141` | Gerador offline rotula-se como IA. | **Alto** |
| DC4 | **progress-log: provedor real ligado ao fluxo** — código: provedor real nunca usado no browser | `progress-log.md:346-353` vs `generateAi.ts:45`, `maturityCoach.ts:51-52` | "Ligado ao fluxo" é falso. | **Crítico** |
| DC5 | **progress-log: 216 testes** — código: última execução declara 216. | `progress-log.md:686-687` | Não verificado em runtime. | **Médio** |

---

## 3. Tabela de falhas completa

| ID | Módulo/Tela | Camada | Problema | Evidência | Impacto | Severidade | Recomendação |
|----|-------------|--------|----------|-----------|---------|-----------|-------------|
| L1 | linkedin-oauth-callback | 3 | Colunas `oauth_state`/`code_verifier` não existem na migration | Edge Function index.ts:63 vs 20260107...sql | Edge Function quebrada em produção | **Crítico** | Migration com oauth_state, code_verifier |
| G1 | gate/gate.ts | 2 | GATE_VERSION 0.1.0, sem no_employer_reference | gate.ts:13,142-237 | PRD A5 não implementado | **Crítico** | Adicionar check + employerReferenceLevel |
| CE1 | content-engine/generate.ts | 1 | Body sem CTA/hashtags | generate.ts:136 | Posts publicados sem CTA/hashtags | **Crítico** | Montar body com CTA+hashtags |
| A1 | ai-gateway (client+server) | 3 | Edge Function nunca chamada do cliente | grep: sem fetch functions/v1 | IA real inacessível | **Crítico** | Bridge cliente → Edge Function |
| DC1 | docs vs code | 3 | GATE_VERSION 0.2.0 declarado, 0.1.0 real | progress-log.md:612 vs gate.ts:13 | Divergência documental | **Crítico** | Alinhar docs ou código |
| DC2 | docs vs code | 3 | buildBody/body com CTA declarado, inexistente | progress-log.md:300 vs generate.ts:136 | Bug reintroduzido | **Crítico** | Corrigir generate.ts |
| DC4 | docs vs code | 3 | Provedor IA "ligado ao fluxo" é falso | progress-log.md:346 vs generateAi.ts:45 | IA real nunca usada | **Crítico** | Ligar cliente à Edge Function |
| CO1 | ConciergePage | 1 | Rascunhos não persistidos | ConciergePage.tsx:39-63 | Rascunhos perdidos | **Crítico** | store.saveDraft após gerar |
| C1 | ContactsPage | 4 | 5 campos RF-4.1 sem UI | ContactsPage.tsx:1-138 | CRM incompleto | **Alto** | UI para tier, phase, DM dates |
| D1 | DashboardPage | 1 | weightedScore não usado | DashboardPage.tsx:221-230 vs score.ts:38-46 | PRD §2.1 não cumprido | **Alto** | Score ponderado no lugar de métricas brutas |
| D2 | DashboardPage | 1 | Publicar sempre demo | DashboardPage.tsx:152 | Nenhum post real sai | **Alto** | Implementar OAuth + botão ligar LinkedIn |
| D3 | DashboardPage | 1 | Edição não persiste | DashboardPage.tsx:126-130 | Alterações perdidas | **Alto** | Ligar DraftEditor à store |
| G2 | content-engine | 2 | validateWriting nunca chamado | generate.ts:163-168 | Palavras banidas não detetadas | **Alto** | Adicionar validateWriting após gerar |
| CE2 | content-engine | 1 | source "ai_generated" para gerador offline | generate.ts:141 | Rótulo falso (IA) | **Alto** | Mudar source para "template_offline" |
| CE3 | content-engine | 2 | validateWriting não chamado no offline | generate.ts:116-219 | Writing rules ignoradas | **Alto** | Adicionar validação pós-geração |
| L2 | LinkedIn OAuth | 4 | Nenhuma UI inicia OAuth | grep: apps/desktop:0 | LinkedIn não ligável | **Alto** | Botão "Ligar LinkedIn" |
| P1 | ProgressPage | 3 | Coaching sempre determinístico | maturityCoach.ts:43,51-52 | IA coaching nunca real | **Alto** | Ligar à Edge Function |
| A2 | ai-gateway | 3 | Edge Function e cliente discordam contrato | gateway.ts:67 vs functions/index.ts:29-31 | Prompts versionados ignorados | **Alto** | Sincronizar prompts |
| A3 | ai-gateway | 3 | AiRun check constraint desatualizada | 20260107...sql:90-93 vs ai.ts:3-15 | Sync de Fase B falha | **Alto** | Atualizar migration |
| EN1 | domain/index.ts | 5 | engagement não exportado do barrel | domain/src/index.ts:1-23 | weightedScore inacessível | **Alto** | Adicionar export |
| EN2 | domain/index.ts | 5 | networking não exportado do barrel | domain/src/index.ts:1-23 | approachGuard inacessível | **Alto** | Adicionar export |
| EN3 | Fase B | 4 | 5 operações networking sem UI | grep: 0 em apps/desktop | Fase B inteira invisível | **Alto** | Criar UI para networking |
| PB1 | publishService | 2 | Demo marca como published, infla maturidade | publishService.ts:40-47 | Métricas corrompidas | **Médio** | Não contar posts demo na maturidade |
| C2 | contacts/entity | 2 | linkedinSsiRelevance nunca persistido | contact.ts:47 vs schema.ts:123-143 | Campo fantasma | **Médio** | Coluna nas duas BDs |
| LS1 | local-store | 5 | linkedinSsiRelevance ausente SQLite | schema.ts:123-143 | Campo nunca persistido | **Médio** | Adicionar coluna |
| LS2 | Supabase | 5 | source check inclui template_offline, domain não | 20260106...sql:23 vs content.ts:57 | Inconsistência schema | **Médio** | Alinhar domain enum |
| LS4 | sync/map.ts | 5 | toDbRow omite nulls | map.ts:34-35 | Nulls não sincronizados | **Médio** | Sincronizar nulls explicitamente |
| CO2 | concierge | 2 | Fallback keywords "crescimento","aprendizagem" | concierge/src/index.ts:94 | Regressão T6.1.2 | **Médio** | Remover fallback |
| A4 | providers.ts | 5 | providerFromEnv lê process.env | providers.ts:97-102 | Risco de exposição | **Médio** | Garantir server-side only |
| G3 | gate/gate.ts | 2 | GateCheckKeySchema sem writing rules | gate.ts:6-14 | Validação incompleta | **Alto** | Adicionar checks |
| CA1 | CalendarPage | 1 | IA toggle produz texto mock | generateAi.ts:45,84 | UX enganosa | **Alto** | Aviso "sem provedor real" |
| S1 | SettingsPage | 4 | SSI não editável | SettingsPage.tsx:1-307 | Sem campo SSI | **Baixo** | Adicionar campo |
| P2 | ProgressPage | 4 | SSI aceita floats | ProgressPage.tsx:270-279 | Validação fraca | **Baixo** | Validar inteiro |
| CA2 | CalendarPage | 4 | weekKey duplicado | CalendarPage.tsx:20-26 vs ConciergePage.tsx:17-23 | Duplicação | **Baixo** | Extrair helper |
| L3 | oauth.ts | 5 | exchangeCodeForToken no cliente | oauth.ts:54-83 | Devia ser server-side | **Médio** | Remover do cliente |

---

## 4. Top 10 Problemas do Sistema

1. **Edge Function quebrada** — linkedin-oauth-callback consulta colunas que não existem (L1)
2. **Gate não implementa employer reference check** — PRD A5 não entregue (G1, DC1)
3. **Body sem CTA/hashtags** — Posts publicados sem elementos essenciais (CE1, DC2)
4. **IA real inacessível** — Edge Function nunca chamada; client sempre MockProvider (A1, DC4)
5. **Concierge não persiste rascunhos** — fluxo quebrado, rascunhos perdidos (CO1)
6. **validateWriting nunca chamado no gerador offline** — palavras banidas não detetadas (G2, CE3)
7. **ContactsPage sem 5 campos RF-4.1** — CRM prometido incompleto (C1, C2)
8. **Engagement score ponderado não usado na UI** — RF-3.1 dead code (D1, EN1)
9. **Fase B networking sem UI** — 5 prompts definidos, 0 ecrãs (EN3)
10. **Divergência docs vs código** — GATE_VERSION, buildBody, template_offline, provider (DC1-5)

---

## 5. Riscos para Produção

| Risco | Probabilidade | Impacto | Mitigação |
|-------|--------------|---------|-----------|
| Edge Function linkedin-oauth-callback crasha | **100%** | Login LinkedIn impossível | Migration urgente |
| IA real nunca usada — utilizador acha que tem IA | **100%** | Expectativa vs realidade | Bridge cliente→Edge Function |
| Posts sem CTA publicados | **100%** | Conteúdo de baixa qualidade | Corrigir generate.ts |
| Maturidade conta posts demo como reais | **100%** | Métricas infladas | Separar contagem demo vs real |
| Rascunhos Concierge perdidos | **100%** | Trabalho perdido | Persistir rascunhos |
| providerFromEnv pode expor chave (com polyfill) | **Baixa** | Exposição de API key | Garantir server-side only |

---

## 6. Riscos de Arquitetura

| Risco | Descrição |
|-------|-----------|
| **Duas verdades de geração** | `content-engine` (offline) e `ai-gateway` (IA) têm lógica de geração, prompt e validação diferentes. A inconsistência entre elas não é gerida. |
| **Edge Function duplicada** | `supabase/functions/ai-gateway/index.ts` tem o seu próprio `SYSTEM_PROMPT` e `userPrompt` — duplica (e diverge de) `packages/ai-gateway/src/prompts.ts`. |
| **Client nunca fala com server de IA** | O desktop app nunca invoca Edge Functions. A arquitetura é "client-side AI" (sempre mock) + "server-side AI" (Edge Function nunca usada). |
| **Módulos mortos** | engagement, networking, Fase B prompts, approachGuard — código escrito, testado, nunca executado em runtime. |
| **Domínio sem barrel completo** | `domain/src/index.ts` não exporta engagement nem networking — qualquer import depende de caminho relativo, quebrando encapsulamento. |

---

## 7. Maturidade Final

| Dimensão | Pontuação (0-10) | Justificação |
|----------|-----------------|-------------|
| **Funcionamento real** | 3/10 | Telas funcionam, mas fluxos críticos estão quebrados (Concierge não persiste, Publicar nunca sai, IA nunca é real, Edge Function não funciona) |
| **Lógica de negócio** | 4/10 | Gate existe, computeMaturity funciona, mas employer reference check ausente, validateWriting não corre no gerador offline, CTA/hashtags perdidos |
| **Integração** | 2/10 | Client nunca fala com server de IA, Edge Function OAuth quebrada por migration incompleta, schema divergente entre SQLite/Supabase/domain |
| **UX funcional** | 5/10 | Onboarding funcional, Dashboard mostra dados, mas modos demo são enganosos (IA toggle, source badge), CRM incompleto, Fase B invisível |
| **Robustez técnica** | 4/10 | Módulos puros bem isolados, mas duplicação de geração, barrel incompleto, módulos mortos, dados não persistidos |
| **Maturidade de produto** | 3/10 | Promete integração LinkedIn, IA real, CRM rico, networking Fase B — mas tudo está incompleto ou quebrado. O que funciona bem é o core offline (gate, computação, UI de telas) |

**Média ponderada: 3.5/10** — Protótipo operacional com backbone sólido (domain, gate, computeMaturity) mas integrações e fluxos completos maioritariamente quebrados ou incompletos.

---

## Adenda de Resolução — 14/09/2026 (pós-WP-01 a WP-07)

Este relatório reflete o estado em **2026-08-31** (`e5397c1`). Todos os achados foram resolvidos na execução subsequente (WP-01 a WP-07, concluídos a 13/09/2026).

### Estado final dos achados

| ID | Problema original | Estado 14/09 |
|----|-------------------|--------------|
| L1 | Edge Function `linkedin-oauth-callback` consulta colunas inexistentes | ✅ Migração `20260831000000` adicionou `oauth_state` + `code_verifier` |
| L2 | Nenhuma UI inicia o fluxo OAuth | ✅ `SettingsPage.tsx` chama `buildAuthorizeRedirect` |
| L3 | `exchangeCodeForToken` no bundle cliente | ✅ Movida para Edge Function exclusivamente |
| G1 | `GATE_VERSION = "0.1.0"` — sem `no_employer_reference` | ✅ `GATE_VERSION = "0.2.0"`, 11 checks |
| G2 | `validateWriting` nunca chamado no gerador offline | ✅ Integrado no gerador |
| G3 | `GateCheckKeySchema` sem writing rules | ✅ Alinhado com os 11 checks |
| CE1 | Body sem CTA/hashtags | ✅ `buildBody` com CTA + hashtags |
| CE2 | `source: "ai_generated"` para gerador offline | ✅ `source: "template_offline"` + `SourceBadge` atualizado |
| CE3 | `validateWriting` não chamado no offline | ✅ (resolvido com G2) |
| D1 | `weightedScore` nunca usado na UI | ✅ Score ponderado no `DashboardPage` |
| D2 | Publicar sempre demo | ✅ OAuth real implementado; publicação real via Edge Function |
| D3 | Edição do `DraftEditor` não persiste | ✅ `updateContent` ligado |
| A1 | Edge Function nunca chamada do cliente | ✅ `aiBridge.ts` → `/functions/v1/ai-gateway` com fallback |
| A2 | Edge Function e cliente discordam no contrato | ✅ EFs importam `jsr:@ghost/ai-gateway` (contrato único) |
| A3 | `ai_runs` CHECK desatualizada | ✅ Migração `20260912000000` — 14 operações; run inserido antes do LLM |
| A4 | `providerFromEnv` lê `process.env` no browser | ✅ Guarda `typeof window === "undefined"` |
| C1 | 5 campos Contact sem UI | ✅ UI de tier/phase/DM dates no `ContactsPage` |
| C2 | `linkedinSsiRelevance` nunca persistido | ✅ Coluna no Supabase; `local-store` arquivado (cloud-first) |
| CA1 | Toggle IA produz texto mock sem aviso | ✅ Aviso explícito quando sem provedor real |
| CA2 | `weekKey` duplicado | ✅ Helper partilhado |
| CO1 | Concierge nunca persiste rascunhos | ✅ `store.saveDraft` chamado após geração |
| CO2 | Fallback keywords no Concierge | ✅ Removido |
| S1 | SSI não editável nas Definições | ✅ Campo SSI adicionado |
| P1 | Coaching sempre determinístico | ✅ `coachMaturityWithAI` via `aiBridge` com fallback |
| P2 | SSI aceita floats | ✅ Validação de inteiro 0-100 |
| PB1 | Demo conta como `published` na maturidade | ✅ Posts demo excluídos da contagem |
| EN1 | `engagement` não exportado do barrel | ✅ `export *` adicionado em `domain/src/index.ts` |
| EN2 | `networking` não exportado do barrel | ✅ `export *` adicionado |
| EN3 | 5 operações de networking sem UI | ✅ UI de DM cold, follow-up, strategic comment |
| LS1 | `linkedinSsiRelevance` ausente no SQLite | ✅ `local-store` arquivado (ADR-0001) — não aplicável |
| LS2 | `source` check do Supabase inconsistente | ✅ Domain enum alinhado com 3 valores |
| LS3 | `linkedin_ssi_relevance` ausente no Supabase | ✅ Coluna adicionada na migration |
| LS4 | `toDbRow` omite nulls | ✅ Nulls sincronizados explicitamente |
| DC1–DC5 | Divergências docs vs código | ✅ Documentação reconciliada (WP-07) |

### Reavaliação de maturidade — 14/09/2026

| Dimensão | 31/08 | 14/09 | Evolução |
|----------|-------|-------|----------|
| Funcionamento real | 3/10 | **9/10** | Fluxos completos: OAuth, publicação real, IA real com fallback, Concierge persiste, notify (Brevo+Resend) |
| Lógica de negócio | 4/10 | **9/10** | Gate 11 checks, validateWriting, employer reference, buildBody com CTA/hashtags |
| Integração | 2/10 | **9/10** | 4/4 EFs deployed; contrato JSR único; OAuth completo; sync 9 entidades + pull 7 tabelas |
| UX funcional | 5/10 | **9/10** | Badges honestos, seeds só em demo, aviso de IA ausente, SSI editável, CRM completo |
| Robustez técnica | 4/10 | **9/10** | 435 testes; teste de contrato automático; CI com gitleaks + deploy-checklist; ADR-0001 |
| Maturidade de produto | 3/10 | **8/10** | OAuth+publicação reais; IA real; CRM rico; notify funcional; cloud-first formal (WP-06) |

**Média ponderada: 8.8/10** — Produto funcional de ponta a ponta. Fase 7 (Escala Ghost) é o próximo ciclo de maturidade.

**Suite de testes em 13/09/2026: 435 testes, 0 falhas, 0 skipped.**