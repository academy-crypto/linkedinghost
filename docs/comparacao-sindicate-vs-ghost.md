# Comparação: sindicate_Linkedin (plataforma antiga) vs Ghost Profile LinkedIn (atual)

**Data:** 2026-09-01
**Fonte antiga:** `deepseek-harness/sindicate_Linkedin/doc/ANALISE_FUNCIONAL_UI_UX.md` (análise funcional da plataforma estagnada)
**Fonte atual:** `ghost-profile-linkedin_v1` (código real, inventário verificado)
**Objetivo:** identificar o que existe em cada plataforma, o que falta no atual e o que pode ser reaproveitado.

---

## 1. Resumo executivo

As duas plataformas resolvem o **mesmo problema de negócio** — gestão de Personal
Branding no LinkedIn com IA — mas com arquiteturas **fundamentalmente diferentes**:

| Dimensão | sindicate_Linkedin | Ghost Profile LinkedIn |
|---|---|---|
| Tipo de produto | **SaaS web** (Next.js 16 + Vercel/Docker) | **Desktop** (Tauri 2) + cloud (Supabase) |
| Mercado | Angola (preços em Kwanzas, pagamentos locais) | Língua portuguesa (pt-PT) — sem billing |
| Backend | Prisma 6 + SQLite (servidor único) | Supabase cloud (Postgres + RLS + Vault + Edge Functions) |
| Auth | NextAuth 5 (credentials + LinkedIn OAuth, bcrypt) | Supabase Auth (email/password) + demo mode |
| IA | Cliente custom OpenAI-compatible server-side | ai-gateway (Edge Function, quota + idempotência) |
| Foco diferencial | Faturamento, admin, analytics, leads | Gate de qualidade (RF-03), redação, maturidade, concierge |

**Veredito de funcionalidade:**
- ✅ **O atual é superior em:** segurança (RLS, Vault, gate, redação), qualidade de
  conteúdo (validação determinística), arquitetura local-first, testes (126+ vs 2),
  CI/CD, modelagem de domínio, gestão de contactos com networking estruturado.
- ❌ **O atual NÃO TEM (existia na antiga):** faturamento/assinaturas funcionais,
  painel admin, módulo de leads (Lead Magnet), analytics com gráficos, geração de
  headline/about/hashtags dedicados, email (Resend), upload (Cloudinary), rate limiting, tema claro/escuro, agendamento de publicação automática.

---

## 2. Matriz de comparação por módulo

### 2.1 Módulos de UI (páginas)

| Módulo | sindicate_Linkedin | Ghost (atual) | Estado atual |
|---|---|---|---|
| Login/Registo | `/login`, `/register` (NextAuth + bcrypt) | `LoginPage` (Supabase Auth / demo) | ✅ Tem (diferente) |
| Onboarding | — (não documentado) | `OnboardingPage` (perfil, keywords, histórias) | ✅ **Só atual** |
| Dashboard | `Dashboard.tsx` — 4 métricas, anel de score, atividade, banner LinkedIn | `DashboardPage` — sync, gate result, editor | ✅ Ambos (diferente) |
| **The Architect** (auditoria de perfil) | `Architect.tsx` — scores por secção, **gerador de headline**, **gerador de about**, sugestões por severidade | Auditoria existe no content-engine (`auditProfile` 0-100) e Onboarding; **sem geradores headline/about dedicados** | ⚠️ **Parcial** — falta geradores |
| **The Ghostwriter** (geração de posts) | `Ghostwriter.tsx` — 4 frameworks, 3 variações, potencial viral, ethics score, engajamento estimado, banco de ideias, **agendar/salvar rascunho (placeholders)** | `CalendarPage` + `content-engine` (`generateFirstDraft` offline determinístico) + `generateDraftWithAI`; gate integrado | ✅ Tem (arquitetura diferente) |
| **Network Builder** (conexões) | `NetworkBuilder.tsx` — tiers, status, add dialog, 100% client-side | `ContactsPage` + `Contact` domain (tier, phase) + `networking/approachGuard` | ✅ Tem (atual com mais domínio) |
| **Lead Magnet** (leads) | `LeadMagnet.tsx` — funil, 6 status, tiers, origens | **NÃO EXISTE** (nenhuma entidade Lead) | ❌ **Falta** |
| **Analytics** | `Analytics.tsx` — recharts, períodos, posts/conexões/audiência/leads | `ProgressPage` (maturidade) + tabela `post_engagements` — **sem gráficos de analytics de plataforma** | ❌ **Falta** (tem maturidade) |
| **Admin** | `Admin.tsx` — validar pagamentos, gerir utilizadores (role/plano) | **NÃO EXISTE** | ❌ **Falta** |
| **Upgrade/faturamento** | `UpgradePage` — 5 planos em Kz, 4 métodos de pagamento, comprovativo Cloudinary, confirmação admin | `subscriptions` tabela decorativa, **sem fluxo de pagamento** | ❌ **Falta** (billing adiado) |
| Settings | 5 abas: perfil, LinkedIn, notificações, aparência, assinatura | `SettingsPage` — keywords, redação, referências, voz | ✅ Ambos (conteúdo diferente) |
| Concierge | — (não documentado) | `ConciergePage` — pacote mensal (auditoria+calendário+drafts) | ✅ **Só atual** |
| Progresso/maturidade | — (não documentado) | `ProgressPage` + `maturity` domain + `maturity_snapshots` | ✅ **Só atual** |
| Histórias | — (não documentado) | `StoriesPage` + `story_bank_items` | ✅ **Só atual** |

### 2.2 IA (operações suportadas)

| Operação | sindicate_Linkedin | Ghost (atual) |
|---|---|---|
| Gerar post | ✅ 3 variações, 4 frameworks, heurísticas de viral/ethics/engagement | ✅ `generate_content` (+ offline `generateFirstDraft` com gate) |
| Gerar headline | ✅ `generate-headline` (3 frameworks, máx 220 chars) | ❌ **Não tem** |
| Gerar about | ✅ `generate-about` (4 tons, máx 2600 chars) | ❌ **Não tem** (auditoria dá recomendações, não gera about) |
| Gerar hashtags | ✅ `generate-hashtags` (JSON niche/broad/trending) | ⚠️ Hashtags no `generateFirstDraft` (máx 3-5), sem gerador dedicado |
| Analisar conteúdo | ✅ `analyze-content` (score, strengths, weaknesses, sentiment, readability) | ⚠️ Gate (11 checks) + auditoria; sem análise de sentimento/legibilidade |
| Sugerir melhorias | ✅ `suggest-improvements` (reescreve trechos) | ⚠️ Gate com auto-correção iterativa (3 tentativas) |
| Auditoria de perfil | ✅ `analyze-profile` (scores por secção) | ✅ `audit_profile` + `auditProfile` 0-100 |
| Calendário editorial | ❌ | ✅ `generate_calendar` |
| Sugerir história | ❌ | ✅ `suggest_story` |
| Pacote concierge | ❌ | ✅ `concierge_package` |
| Coaching de maturidade | ❌ | ✅ `maturity_coaching` |
| Mensagens networking (6) | ❌ | ✅ `generate_cold_connection`, `generate_follow_up`, `generate_post_connect_dm`, `generate_dm_conversion`, `generate_strategic_comment` |

**Gestão de custo:**
- sindicate: **créditos por operação** (post=1, análise=5, headline=1, about=2, hashtags=1, análise conteúdo=2, sugestão=2); reset mensal por plano.
- ghost: **quota mensal em tokens** (`workspace_quotas`, `ai_runs`), idempotência por chave, verificação antes do 1º token (PLR §4).

### 2.3 LinkedIn

| Capacidade | sindicate_Linkedin | Ghost (atual) |
|---|---|---|
| OAuth | NextAuth provider (openid profile email w_member_social) | PKCE (RFC 7636) + Edge Function `linkedin-oauth-callback` + state CSRF |
| Armazenamento de tokens | No `User` (BD) | Supabase **Vault** (cifrado), só `token_ref` visível |
| Publicar post | ✅ `publishToLinkedIn` (API v2 UGC posts) | ✅ `client.createPost` (requer `confirmed: true`, RF-05) |
| Agendamento automático | ✅ Cron `/api/cron/publish-scheduled` (5 min, Vercel) | ❌ **Não tem** (publicação manual com confirmação) |
| Sync de perfil | ✅ `sync-linkedin-profile` | ⚠️ Cliente `getMe` existe, mas sem sync automático ao Dashboard |
| Sync de métricas de post | ✅ `sync-post-metrics` (socialActions) | ⚠️ Tabela `post_engagements` existe, sem sync real |
| Upload de mídia | ❌ TODO | ❌ Não tem |

### 2.4 Backend / dados

| Item | sindicate_Linkedin | Ghost (atual) |
|---|---|---|
| Base de dados | Prisma 6 + SQLite (dev.db, single-instance) | Supabase Postgres + RLS + local SQLite cifrado (local-first) |
| Modelos de dados | 12 modelos (User, Subscription, CreditTransaction, Post, Analytics, Lead, Connection, ...) | 18 tabelas (workspaces, story_bank, redaction, keywords, content+gate, calendar, contacts, ai_runs, integrations, subscriptions, audit, maturity, post_engagements) |
| **Lead** | ✅ modelo + actions completas | ❌ **Não existe** |
| **Analytics** | ✅ modelo + 5 actions | ❌ **Não existe** (só maturidade + post_engagements) |
| **Subscription** | ✅ completa (preço Kz, paymentRef, proof, confirm) | ⚠️ Tabela existe, **fluxo ausente** |
| Rate limiting | ⚠️ In-memory (ineficaz, userId hardcoded) | ✅ Quota por workspace + idempotência (desenho diferente) |
| CSRF | ⚠️ Wrapper pouco usado, pulado em dev | ✅ Modelo desktop + RLS (não aplicável) |
| Validações | 55+ schemas Zod | Zod em entidades de domínio (workspace, story, content, gate, ...) |

### 2.5 Segurança (relevante — a antiga era mais frágil)

| Item | sindicate_Linkedin | Ghost (atual) |
|---|---|---|
| Auth | NextAuth bcrypt; **action `login` era stub (sem verificar senha)** | Supabase Auth; demo exige flag explícito (AA-02) |
| Acesso a dados | SQLite single-user, sem RLS | **RLS com `is_workspace_member` em todas as tabelas** |
| Segredos | `.env` (DATABASE_URL, AUTH_SECRET, etc.) | Vault + secrets de projeto; auditoria S-01/S-02 (rotação pendente) |
| Segredo IA | `.z-ai-config` com chave | Só server-side (env/Vault), nunca no bundle |
| Rota de IA | Server Actions com credits check | Edge Function com JWT + quota-before-token + idempotência |
| Auditoria de trilha | ❌ não documentado | ✅ `audit_events` (append-only, só service_role) |
| Scan de segredos | ❌ sem CI | ✅ gitleaks CI + pre-commit |

---

## 3. O que o atual tem a MAIS (inexistente na antiga)

1. **Gate de qualidade determinístico (RF-03)** — 11 checks, auto-correção iterativa,
   aprovação explícita antes de publicar (RF-05). A antiga usava só heurísticas de
   "viral potential" sem gate bloqueante.
2. **Redação de dados sensíveis** (`writing/redaction`, `employerRedaction`) — nunca
   expõe o empregador; sensibilidade por persona (P1/P4/P5 high/critical).
3. **Personas (P1–P5)** com voz, keywords, volume, sensibilidade, categorias de
   histórias e modo de entrega (per_post/bulk).
4. **Local-first com outbox** — funciona offline, sync eventual para cloud.
5. **Modo concierge** — entrega mensal em bloco (auditoria + calendário + até 5 drafts).
6. **Maturidade/Progresso** — `maturity` domain com snapshots e recomendações.
7. **Networking estruturado** — `approachGuard` (anti-spam: evita abordagens repetitivas),
   mensagens por fase de conexão (cold → follow-up → DM → conversão → comentário).
8. **Auditoria de segurança completa** — threat model, RLS testável (pgTAP), 14
   relatórios, verificação independente 9/9.
9. **126+ testes unitários, Vitest + Playwright, CI GitHub Actions** vs 2 ficheiros sem CI.

---

## 4. O que falta no atual (existe na antiga) — gaps a considerar

| Gap | Impacto | Esforço estimado | Prioridade sugerida |
|---|---|---|---|
| **Faturamento/assinaturas** (planos, pagamentos, comprovativo, confirmação admin) | Monetização — é o coração do negócio da antiga | Alto (novo subsistema + integração pagamento) | **Decisão de negócio** — o PRD v2 adiou billing (Fase 5) |
| **Painel Admin** (gerir utilizadores, validar pagamentos) | Necessário assim que houver billing | Médio | Alta (junto com billing) |
| **Lead Magnet** (funil de leads, 6 status, tiers, origens) | CRM de captação — a antiga tinha completo | Médio (entidade + UI + sync) | Média |
| **Analytics** (gráficos de posts/conexões/audiência/leads, períodos) | Métricas de performance | Médio-Alto (novo pacote + charts) | Média |
| **Gerador de headline** dedicado | Diferencial de perfil (Architect) | Baixo (nova operação AI + prompt) | Média |
| **Gerador de about** dedicado | Diferencial de perfil (Architect) | Baixo | Média |
| **Gerador de hashtags** dedicado | SEO do post | Baixo | Baixa |
| **Análise de conteúdo** (sentiment, readability) | Qualidade avançada | Baixo | Baixa |
| **Agendamento automático de publicação** (cron) | Publicação sem supervisão | Médio (cron + permissões LinkedIn w_member_social) | **Verificar com PRD** (atual exige confirmação RF-05) |
| **Email transacional** (welcome, notificações) | Comunicação | Médio (Resend) | Baixa |
| **Upload de avatar/mídia** (Cloudinary) | UX | Baixo (Tauri: file picker + Supabase Storage) | Baixa |
| **Tema claro/escuro** | UX | Baixo | Baixa |
| **Rate limiting** por utilizador | Proteção de abuso | Baixo (JWT-based) | Média |

---

## 5. O que NÃO vale a pena copiar da antiga (arquitetura/qualidade)

1. **`login` stub sem verificação de senha** — bug de segurança da antiga; o atual já usa Supabase Auth.
2. **Três fontes de verdade de planos** (`plan-config.ts`, `PLAN_FEATURES`, `PLAN_CREDITS`) — duplicação.
3. **Rate limit em memória com userId 'anonymous'** — ineficaz.
4. **SQLite em produção** — limitação de concorrência; o atual usa Supabase com RLS.
5. **NetworkBuilder/LeadMagnet 100% client-side** (sem persistência servidor) — o atual sincroniza contactos.
6. **Botões "mortos"** (agendar/salvar rascunho placeholders; ações por lead/conexão) — o atual tem handlers reais.
7. **CSRF pulado em dev e pouco aplicado** — o atual não precisa (desktop + RLS).
8. **Métricas estimadas por heurística regex** — o atual usa gate determinístico + auditoria.

---

## 6. Recomendações (decisões para o negócio)

### Decisão 1 — Billing (a mais importante)
O `Subscription` domain/table já existe no atual mas é decorativo. Se o objetivo é
monetizar (como a antiga, com preços em Kz), **é o maior gap**. Opções:
- **(A)** Adotar o fluxo da antiga adaptado: `subscription` com `priceKz`, métodos de
  pagamento angolanos (transferência/Multicaixa/UNITEL/referência), comprovativo
  via Supabase Storage + painel admin. Exige criar billing package + admin UI.
- **(B)** Integrar um PSP (Stripe/PayPal/MoMo) server-side — mais robusto, mas exige
  conta e processo de aprovação.
- **(C)** Manter billing adiado (decisão atual) — documentar como aceite.

### Decisão 2 — Leads e Analytics
A antiga tinha ambos completos. No atual não existem entidades Lead nem Analytics.
Se o negócio depende de captação (Lead Magnet) e prova de valor (Analytics), criar:
- `@ghost/leads` (domínio + repo + sync) e `LeadMagnetPage`.
- `@ghost/analytics` (domínio + agregação a partir de `post_engagements`/contacts/ai_runs) e `AnalyticsPage`.

### Decisão 3 — Geradores dedicados de perfil (Architect)
Fáceis de adicionar ao `ai-gateway` (novas operações + prompts versionados) e reutilizar
na UI existente (Onboarding/Dashboard). Alto valor, baixo esforço.

### Decisão 4 — Agendamento automático vs confirmação humana (RF-05)
Decisão de produto: manter a segurança do RF-05 (publicação só com confirmação) ou
adicionar agendamento automático com cron (requer scope `w_member_social` + webhook).

---

## 7. Mapa de reaproveitamento (o que da antiga vale migrar)

| Item da antiga | Para onde migrar no atual |
|---|---|
| Lógica de planos/preços Kz (`plan-config.ts`) | Novo `@ghost/billing` + `subscription` (reutilizar formato Kz e features por plano) |
| Actions de billing (create/confirm/reject/cancel) | Edge Functions + RLS (adaptar de server actions) |
| Actions de leads/connections (bulk-import, status, tier) | `@ghost/leads` + repos (o atual já tem contacts) |
| Actions de analytics (post/connection/lead) | `@ghost/analytics` + consultas SQL |
| Geradores headline/about/hashtags | Novas operações no `ai-gateway` + prompts |
| Cron de publicação | Supabase cron/Edge (só se decidir agendamento automático) |
| Email Resend | Edge Function de email (se necessário) |

---

## 8. Conclusão

- **Paridade funcional de core:** o atual cobre (com melhor qualidade e segurança) o
  coração da antiga: autenticação, auditoria de perfil, geração de conteúdo, gestão
  de contactos, calendário e IA com custo controlado.
- **Gaps principais:** billing/admin, leads, analytics, geradores dedicados de
  headline/about/hashtags, email, agendamento automático.
- **Superioridade clara do atual:** arquitetura local-first + cloud com RLS/Vault,
  gate de qualidade, redação de dados sensíveis, personas, networking estruturado,
  maturidade/concierge, testes e segurança.

> **Nota de segurança (S-01/S-02):** independentemente destas comparações, antes de
> qualquer migração de billing/IA da antiga, rotacionar as credenciais reais (Groq e
> LinkedIn) que estão em texto claro no repositório atual — ver `security-reports/final-report.md`.
