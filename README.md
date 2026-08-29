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
| 5 | Modo concierge e monetização (entrega em bloco; billing adiado) | Concluída (sem billing) |
| 6 | Qualidade: correção de bugs (keywords, CTA/hashtags, source), configurações de conta, UX/acessibilidade, IA e LinkedIn reais | Em curso (6.0–6.1 concluídos) |

## Documentos

- [`PRD v2.0`](./ghost-profile-linkedin-prd-v2.md) — requisitos do produto
- [`PLR v2.0`](./ghost-profile-linkedin-plr-agent-loop-v2.md) — roadmap técnico e instruções do agente
- [`docs/threat-model.md`](./docs/threat-model.md) — modelo de ameaças
- [`docs/progress-log.md`](./docs/progress-log.md) — log de progresso da execução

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