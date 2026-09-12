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
- **Cache local:** SQLite com outbox de sincronização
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

## Documentos

- [`PRD v2.0`](./ghost-profile-linkedin-prd-v2.md) — requisitos do produto
- [`PLR v2.0`](./ghost-profile-linkedin-plr-agent-loop-v2.md) — roadmap técnico e instruções do agente
- [`docs/threat-model.md`](./docs/threat-model.md) — modelo de ameaças
- [`docs/progress-log.md`](./docs/progress-log.md) — log de progresso da execução
- [`docs/issue-tracker.md`](./issue-tracker.md) — ciclos de resolução P0–P3 (05–09/09), um ID por commit
- [`docs/arquitetura-analise-integracoes-2026-09.md`](./arquitetura-analise-integracoes-2026-09.md) — análise de arquitetura (achados F1–F12)
- [`docs/plano-implementacao-faseado-ghost-profile-v2.md`](./plano-implementacao-faseado-ghost-profile-v2.md) — plano faseado do resíduo (Fases 1–7)
- [`docs/relatorio-estado-ghost-profile-v2-2026-09-12.md`](./relatorio-estado-ghost-profile-v2-2026-09-12.md) — censo de estado de hoje (feito / em andamento / pendente / inconsistências)
- [`docs/wayfinder/map.md`](./wayfinder/map.md) — mapa de decisão do resíduo F1–F12 ([tickets](./wayfinder/tickets/))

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