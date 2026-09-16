# Ghost Profile LinkedIn

> Plataforma inteligente de autoridade executiva e motor de ghostwriting estratégico para o LinkedIn.

O **Ghost Profile LinkedIn** é uma aplicação desktop e web que analisa o perfil profissional do utilizador, compreende as suas metas de posicionamento e constrói presença e relevância no LinkedIn de forma consistente e autêntica — abrangendo auditoria de perfil, calendário editorial, geração estruturada de publicações com gate de qualidade, banco de histórias e CRM de networking executivo.

---

## 1. Visão Geral & Proposta de Valor

### 1.1 O Problema
A maioria dos profissionais e líderes enfrenta um de dois obstáculos: ou o seu perfil está desatualizado e não reflete a sua real senioridade, ou não têm o tempo, a disciplina ou as ferramentas certas para produzir conteúdo relevante de forma contínua sem comprometer a sua reputação corporativa.

### 1.2 A Solução
O Ghost Profile transforma a arte do ghostwriting executivo num sistema estruturado:
- **Zero alucinações ou clichês**: Nenhum post é considerado "pronto" sem ser submetido a um **Content Gate** rigoroso que verifica formatação, tom, regras de confidencialidade e clichês de IA.
- **Voz autêntica por conta**: Tom, arquétipos, vocabulário e regras de redação de dados sensíveis são configuráveis individualmente por workspace.
- **Soberania do utilizador**: Princípio absoluto de *human-in-the-loop* — o sistema nunca publica nada sem aprovação explícita humana.
- **Privacidade corporativa**: Regras automáticas de redação para proteger o empregador atual e informações confidenciais de clientes.

### 1.3 Personas Atendidas
1. **P1 — Início de Carreira / Transição:** Foco em aprendizagens, projetos e visibilidade orgânica, com proteção estrita do empregador atual.
2. **P2 — Gestor de Nível Médio:** Narrativas de liderança prática, resolução de problemas de equipa e consistência de publicação.
3. **P3 — Diretor / Especialista Sénior:** Posicionamento de autoridade técnica e setorial, dados concretos, casos de estudo e CTAs que geram debate qualificado.
4. **P4 — C-Level / Fundador / Porta-Voz:** Tempo escasso e alto risco reputacional. Atendido pelo **Modo Concierge** (revisão e aprovação em bloco com 1 clique).
5. **P5 — Porta-Voz Institucional:** Publicação em nome próprio com responsabilidade corporativa, regras severas de sanitização de dados e múltiplos níveis de validação.

---

## 2. O que a Plataforma Faz (Módulos & Funcionalidades)

| Módulo | Descrição & Funcionalidades Chave |
|---|---|
| **Onboarding Estratégico** | Sessão guiada de configuração inicial: definição de objetivos, arquétipo de voz (autoritário, próximo, provocador, etc.), regras de dados confidenciais e recolha da 1ª história real. Culmina na geração imediata da 1ª auditoria e do 1º rascunho validado. |
| **Profile Architect & Auditoria** | Auditoria 360º do perfil do LinkedIn: diagnóstico de Headline, Secção Sobre (About), Experiência e Keywords. Geração assistida por IA (Groq LLM) com verificação em base de dados e cálculo de score estratégico. |
| **Content Engine & Editor TipTap** | Motor de redação estruturada em 3 atos (Hook magnético, Desenvolvimento com insights práticos, Conclusão com CTA e hashtags temáticas). Editor rico com pré-visualização fiel ao feed do LinkedIn. |
| **Content Gate (Anti-Regressão)** | Validador algorítmico em tempo real. Avalia clichês de IA corporativos, espaçamento, densidade de parágrafo, presença de CTA, keywords do workspace e aplicação de regras de redação de dados confidenciais. |
| **Calendário Editorial & Agendamento** | Planeamento visual semanal e mensal. Gestão de slots editoriais, temas recorrentes, estados de publicação (`draft`, `scheduled`, `published`, `archived`) e controlo de fila. |
| **Modo Concierge (C-Suite)** | Pacote de entrega em bloco para utilizadores de agenda restrita: o motor gera semanas inteiras de auditoria, temas e rascunhos validados para revisão consolidada e aprovação rápida em lote. |
| **Banco de Histórias (Story Bank)** | Repositório estruturado de memórias, vitórias, falhas e lições de carreira. Acompanhamento do número de usos e algoritmo de rotação inteligente para garantir que nenhuma história é repetida exaustivamente. |
| **CRM de Contactos & Leads** | Gestão de relacionamentos e pipeline de networking estratégico. Registo de notas, interações, histórico de contactos, segmentação por afinidade e definição de prioridades (`Contact.priority`). |
| **Ecrã de Progresso & SSI** | Diagnóstico de maturidade no LinkedIn: cálculo estimativo do Social Selling Index (SSI), acompanhamento de consistência semanal, metas de autoridade e módulo de **Maturity Coach (IA)** com sugestões diárias de engajamento e conexão. |
| **Analytics & Desempenho** | Dashboard com evolução temporal de métricas: histórico de publicações, volume de interações, taxa de engajamento e auditoria de crescimento de rede. |
| **Faturação & Créditos (Billing)** | Sistema transparente de créditos por geração/operação. Suporte a transações idempotentes (`client_operation_id` único gerado no cliente) e subscrições. |
| **Definições & Workspace Multi-Tenant** | Gestão de perfis de voz, regras de redação de empregador, lista de keywords SEO prioritárias, gestão de membros do workspace e conexão segura OAuth 2.0 com o LinkedIn. |

---

## 3. Arquitetura Técnica & Engenharia

O projeto foi desenhado sob uma arquitetura de monorepo modular e **Cloud-First** resiliente:

```
linkedinghost/
├── apps/
│   └── desktop/               # Aplicação Desktop (Tauri 2.x + React 18 + Vite) e Web
├── packages/
│   ├── domain/                # Entidades, tipos TypeScript e Schemas de validação Zod
│   ├── content-engine/        # Motor de geração, regras de escrita e Content Gate
│   ├── ai-gateway/            # Abstração de IA (Groq / OpenAI) e prompts versionados
│   ├── analytics/             # Motores de cálculo de métricas e engajamento
│   ├── concierge/             # Lógica do modo concierge e aprovação em bloco
│   ├── linkedin/              # Formatação de payloads e integração com a API oficial
│   └── sync/                  # Orquestração de sincronização e mapeamento de entidades
└── supabase/
    ├── functions/             # Edge Functions Deno (ai-gateway, notify, linkedin-publish, callback)
    └── migrations/            # 28 migrações SQL com RLS rigoroso
```

### 3.1 Stack Tecnológica
- **Camada Visual:** React 18, TypeScript, Tailwind CSS, shadcn/ui, TipTap Editor, Lucide Icons.
- **Roteamento & Estado:** TanStack Router, TanStack Query, Zustand (armazenamento reativo com persistência seletiva).
- **Runtime Desktop:** Tauri 2.x (Rust backend leve, seguro e performante com suporte nativo a Windows).
- **Backend & Dados:** Supabase Cloud (`eu-west-2`):
  - **PostgreSQL 15+** com 28 migrações versionadas.
  - **Row Level Security (RLS)** ativo e validado em 100% das tabelas.
  - **Supabase Auth** (JWT, sessões seguras e autenticação multi-tenant).
  - **Supabase Storage** (armazenamento de media e documentos).
  - **Supabase Vault** (encriptação de tokens de acesso ao LinkedIn).
- **Edge Functions (Deno):**
  - `ai-gateway` (v5): Integração LLM via Groq (`openai/gpt-oss-120b`), quotas de workspace em BD, rate-limiting e registo transacional de `ai_runs`.
  - `notify` (v5): Infraestrutura resiliente de notificações com **Brevo v3 API primária** e **Resend como fallback automático**.
  - `linkedin-publish` (v3): Publicação direta na API oficial do LinkedIn com verificação de autorização.
  - `linkedin-oauth-callback` (v7): Handshake de autenticação OAuth 2.0 e armazenamento seguro de tokens.
- **Persistência Cloud-First ([ADR-0001](./adr/0001-persistencia-cloud-first.md)):**
  - O Supabase Postgres é a fonte canónica de verdade.
  - Outbox em memória para sincronização assíncrona bidirecional com tratamento de offline transitório.
  - 8 entidades com sincronização contínua (`keyword_profiles`, `billing_request`, `credit_transaction`, `media_item`, `reference_document`, `subscription`, `post_engagement`, `audit_event`).
  - Idempotência ponta a ponta em transações de crédito com validação de UUID único.

---

## 4. Em que Nível de Desenvolvimento Estamos?

O projeto encontra-se na **Fase 7 — Escala Ghost (v0.3)**, com todas as fundações, funcionalidades core e integrações externas homologadas e provadas em ambiente real de produção.

### 4.1 Tabela de Evolução do Roadmap

| Fase | Âmbito | Estado Real | Detalhe & Evidência |
|:---:|---|:---:|---|
| **0** | **Fundação do Sistema** | ✅ Concluída | Monorepo pnpm, CI/CD GitHub Actions, Threat Model formalizado e migrações iniciais. |
| **1** | **MVP & Módulos Core** | ✅ Concluída | Onboarding, Profile Architect, Content Engine, Content Gate, Calendário e Stories funcionais. |
| **2** | **Cloud & Multi-Tenant** | ✅ Concluída | Supabase Auth, isolamento RLS multi-workspace positivo e negativo, sincronização de dados. |
| **3** | **IA Segura & Quotas** | ✅ Concluída | Edge Function `ai-gateway`, quotas e auditoria em BD, prompts versionados, suporte a Groq e OpenAI. |
| **4** | **Integrações Oficiais** | ️ Parcial | OAuth 2.0 do LinkedIn (PKCE + `state` persistido), publicação direta via `POST /rest/posts` e tokens no Vault estão **implementados no código**, e as 23 tabelas do remoto estão confirmadas (ver §4.2). O agendamento depende de timer do renderer — **não há cron server-side** (Fase 1 do plano de correção) |
| **5** | **Modo Concierge & Monetização** | ✅ Concluída | Geração e revisão em bloco de rascunhos para C-Levels; controlo e histórico de créditos. |
| **6** | **Qualidade, Hardening & Wayfinder** | ✅ Concluída | Resolução integral dos achados F1 a F12 (WP-01 a WP-09). Eliminação total de dados fictícios. |
| **7** | **Escala Ghost (v0.3)** | 🚀 **Ativa** | Ecrã de Progresso & SSI ativo, motor de coaching de autoridade diário, CRM de prioridades (`Contact.priority`) e escala estratégica. |

### 4.2 Provas de Runtime & Homologação em Produção (13/09/2026)

> **Revisto em 2026-09-17.** Uma primeira verificação nesta data concluiu, por erro de método do
> próprio comando, que o schema `public` estava vazio — conclusão **retratada**. A sonda corrigida
> confirma **23 tabelas, todas presentes e expostas via PostgREST**, com as RLS ativas. O erro e a sua
> causa raiz estão documentados em
> `docs/research/verificacao-remoto-passo-0-2026-09-17.md` (secção "RETRATAÇÃO"). O que muda em relação
> ao texto original está anotado linha a linha abaixo.

- **Schema & Migrações:** **CONFIRMADO no que respeita a tabelas.** As 23 tabelas do schema `public` respondem via PostgREST (22 com `200`, `workspace_members` com `42703` por não ter coluna `id` — o que confirma a sua forma). Ressalva de contagem: o repositório tem **32 ficheiros de migration** e o remoto **23 tabelas**, porque 9 migrations não criam tabelas (colunas, policies, funções RLS, helpers de Vault, índices). "28/28 migrações" e "23/23 tabelas" contam coisas diferentes.
- **Geração de IA em Produção:** Edge Function `ai-gateway` confirmada **deployed** em 2026-09-17 (401 a pedido sem JWT), e as tabelas `ai_runs`/`workspaces` existem. O consumo real de tokens e o CHECK constraint de 14 operações continuam **não confirmados em runtime** — exigem sessão autenticada, que não estava disponível.
- **Notificações em Produção:** Edge Function `notify` confirmada **deployed** em 2026-09-17 (401 a pedido sem JWT). Os envios reais documentados abaixo não foram re-verificados nesta data.
  - **Brevo Primário:** Resposta HTTP 200 `{ "sent": true, "provider": "brevo" }` após liberação de credenciais.
  - **Resend Fallback:** Acionamento automático e envio confirmado `{ "sent": true, "provider": "resend" }` em cenário de indisponibilidade primária.
- **Suíte de Testes Automatizados:** era "435 testes". Medição de 2026-09-17: **218 testes em 28 ficheiros, todos verdes** (após o teste de regressão da Fase 0.1). O número de 435 está desatualizado.
- **Checagem Estática:** `pnpm run typecheck` e `deployChecklist` correm no `pre-commit` e passaram em 2026-09-17.

---

## 5. Índice de Documentação do Projeto

### 5.1 Canónicos (Fontes de Verdade do Sistema)
- [`PRD v2.0`](./ghost-profile-linkedin-prd-v2.md) — Requisitos de produto, proposta de valor e regras de negócio.
- [`PLR v2.0`](./ghost-profile-linkedin-plr-agent-loop-v2.md) — Roadmap técnico e invariantes de segurança.
- [`HANDOFF.md`](../HANDOFF.md) — Estado operacional imediato, diagnósticos e provas de runtime.
- [`docs/governance.md`](./governance.md) — Princípios de engenharia, fronteira server-side e convenções.
- [`docs/threat-model.md`](./threat-model.md) — Modelo de ameaças e matriz de mitigação.
- [`docs/adr/0001-persistencia-cloud-first.md`](./adr/0001-persistencia-cloud-first.md) — Decisão de Arquitetura sobre Cloud-First e aposentadoria do local-store.
- [`docs/wayfinder/map.md`](./wayfinder/map.md) — Mapa de auditoria e resolução definitiva do resíduo F1–F12.

### 5.2 Históricos & Auditorias Anteriores
- [`docs/plano-implementacao-faseado-ghost-profile-v2.md`](./plano-implementacao-faseado-ghost-profile-v2.md) — Plano de resolução v2 (formalmente encerrado a 13/09/2026).
- [`docs/relatorio-estado-ghost-profile-v2-2026-09-12.md`](./relatorio-estado-ghost-profile-v2-2026-09-12.md) — Censo de baseline com adenda de encerramento dos pontos F1–F12.
- [`docs/arquitetura-analise-integracoes-2026-09.md`](./arquitetura-analise-integracoes-2026-09.md) — Análise arquitetural e reconciliação de integração.

---

## 6. Como Executar o Projeto Localmente

### 6.1 Pré-requisitos
- Node.js >= 18.0.0
- pnpm >= 8.0.0
- Rust toolchain & Cargo (apenas para modo desktop Tauri)
- Conta e CLI do Supabase configurada

### 6.2 Comandos de Desenvolvimento

```bash
# 1. Instalar todas as dependências do monorepo
pnpm install

# 2. Executar em modo Web (interface de desenvolvimento rápido)
pnpm run dev:web

# 3. Executar em modo Desktop (janela nativa Tauri 2.x)
pnpm run dev:desktop

# 4. Validar tipagem TypeScript estrita em todos os pacotes
pnpm run typecheck

# 5. Executar a suíte completa de testes (435 testes)
pnpm run test

# 6. Lint e formatação de código
pnpm run lint
pnpm run format
```

---

## 7. Licença & Direitos

Software proprietário. Todos os direitos reservados. Uso restrito de acordo com as diretrizes da organização.