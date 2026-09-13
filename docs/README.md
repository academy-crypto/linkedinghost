# Ghost Profile LinkedIn

Motor de ghostwriting para LinkedIn que analisa o perfil atual do utilizador,
compreende os seus objetivos e desenvolve presença no LinkedIn por ele — com
auditoria, calendário editorial, geração de conteúdo estruturado e gestão de
contactos.

## Stack

- **Desktop:** Tauri 2.x + React/TypeScript + Vite
- **Roteamento:** TanStack Router
- **Estado:** TanStack Query + Zustand
- **Validação:** Zod
- **UI:** Tailwind CSS + shadcn/ui
- **Editor:** TipTap
- **Backend:** Supabase (Postgres, Auth, Storage, Realtime, Edge Functions)
- **Persistência:** Cloud-first (Supabase Postgres) com outbox na memória e sincronização assíncrona; SQLite arquivado em attic/ ([ADR-0001](./adr/0001-persistencia-cloud-first.md))
- **Testes:** Vitest + Playwright
- **CI:** GitHub Actions

## Fases do roadmap

| Fase | O quê | Estado |
|------|-------|--------|
| 0 | Fundação: monorepo, CI, threat model, migrações | Concluída |
| 1 | MVP local-first: onboarding, auditoria, geração, calendário, histórias | Concluída |
| 2 | Conta e cloud: Supabase Auth, RLS, sync | Concluída |
| 3 | IA segura: ai-gateway, quotas, prompts versionados | Concluída |
| 4 | Integrações: LinkedIn API, CRM | Concluída |
| 5 | Modo concierge e monetização | Concluída |
| 6 | Corretivas e UX: bugs, Definições, design system, AI gateway, LinkedIn real | Concluída |
| 7 | Escala Ghost: roadmap de maturidade, ecrã de Progresso, Contact.priority, SSI, coaching IA, engagement manual, KPIs/histórico | Ativa (v0.3) |

## Índice de Documentação (Canónico vs Histórico)

### Canónicos (Fonte de Verdade Atual)
- [`PRD v2.0`](./ghost-profile-linkedin-prd-v2.md) — Requisitos de negócio e visão de produto.
- [`PLR v2.0`](./ghost-profile-linkedin-plr-agent-loop-v2.md) — Roadmap técnico e invariantes de segurança.
- [`docs/governance.md`](./governance.md) — Regras de ouro de engenharia, fronteira server-side e convenções de commit.
- [`docs/threat-model.md`](./threat-model.md) — Modelo de ameaças e proteções ativas.
- [`docs/adr/`](./adr/README.md) — Registos de Decisão de Arquitetura ([ADR-0001](./adr/0001-persistencia-cloud-first.md)).
- [`docs/wayfinder/map.md`](./wayfinder/map.md) — Mapa de resolução do resíduo F1–F12 (todos os bilhetes fechados e provados em runtime).
- [`HANDOFF.md`](../HANDOFF.md) — Estado operacional imediato e prova de runtime dos serviços externos.

### Planeamento e Auditoria
- [`docs/arquitetura-analise-integracoes-2026-09.md`](./arquitetura-analise-integracoes-2026-09.md) — Análise arquitetural com adenda de resolução dos achados F1–F12.
- [`docs/plano-implementacao-faseado-ghost-profile-v2.md`](./plano-implementacao-faseado-ghost-profile-v2.md) — Ordem das fases pós-fundação.
- [`docs/relatorio-estado-ghost-profile-v2-2026-09-12.md`](./relatorio-estado-ghost-profile-v2-2026-09-12.md) — Censo de baseline e verificação estática.

### Históricos / Superados
- `docs/issue-tracker.md` — Histórico dos ciclos de resolução P0–P3 (05–09/09).
- `docs/progress-log.md` — Log de marcos das fases iniciais.
- `docs/auditoria-*` & `docs/handoff-*` — Relatórios pontuais de auditoria e transição de sprints anteriores.
- `docs/walkthrough*.md` & `docs/implementation_plan*.md` — Planos temporários de sessões passadas.

## Como começar

```bash
# Instalar dependências
pnpm install

# Desenvolvimento desktop (requer Rust toolchain)
pnpm run dev:desktop

# Desenvolvimento web-only
pnpm run dev:web

# Verificar tipos
pnpm run typecheck

# Rodar testes
pnpm run test

# Lint + format
pnpm run lint
pnpm run format
```

## Licença

Privado — todos os direitos reservados.