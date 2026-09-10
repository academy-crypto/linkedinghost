# Ghost Profile LinkedIn

Motor de ghostwriting para LinkedIn que analisa o perfil atual do utilizador,
compreende os seus objetivos e desenvolve presença no LinkedIn por ele — com
auditoria, calendário editorial, geração de conteúdo estruturado e gestão de
contactos.

## Stack

Estado real medido no código a 2026-09-10 (evidência em
`docs/auditoria-2026-09-10-relatorio.md`, eixo Front-end). As linhas com ⚠ corrigem
afirmações que este README fazia sem correspondência no código.

- ⚠ **Desktop:** React 19 + TypeScript + Vite. Existe `apps/desktop/src-tauri/` e o job
  `tauri` na CI, mas o renderer **não importa** `@tauri-apps/api` (0 ocorrências em
  `apps/desktop/src`) — hoje a app corre como SPA web (deploy Vercel: `docs/deploy.md`).
- ⚠ **Roteamento:** não há router. A navegação é o campo `page` em zustand
  (`apps/desktop/src/lib/appState.ts:37,95`). `@tanstack/react-router` está declarado em
  `apps/desktop/package.json` mas **não é importado** em lado nenhum.
- **Estado:** Zustand (`lib/appState.ts`, `stores/onboarding.ts`) + store de aplicação em
  memória (`lib/store.ts` → `MemoryStore`). ⚠ `@tanstack/react-query` está declarado e o
  `QueryClientProvider` monta-se em `main.tsx:21`, mas não existe um único `useQuery`.
- **Validação:** Zod (`packages/domain`).
- ⚠ **UI:** Tailwind CSS com componente próprio (`apps/desktop/src/components/ui.tsx`) —
  **sem shadcn/ui** (o ficheiro declara-o, linha 5). Ícones: `lucide-react`.
- ⚠ **Editor:** `<textarea>` nativo com validação (`components/DraftEditor.tsx:74`);
  **TipTap não está instalado**.
- **Backend:** Supabase (Postgres, Auth, RLS, Vault, Edge Functions Deno). ⚠ Storage não
  está configurado — `supabase/config.toml:120` continua comentado (ver `MEDIA-01`).
- ⚠ **Cache local — decisão D-01 (2026-09-10): a stack passa a ser cloud-first.**
  `packages/local-store` (SQLite cifrado + outbox) existe como **biblioteca**, nunca foi
  dependência da app, e **não passa a ser**: modo offline só com um motivo concreto em cima
  da mesa. O plano é remover o `MemoryStore` e ler/escrever directamente no Supabase
  (`SYNC-03`). **Estado actual enquanto isso não acontece:** o `MemoryStore` não persiste e o
  sync é **push-only** (não há pull) → um refresh limpa as entidades.
- **Testes:** Vitest (**423** testes) + Playwright (1 spec e2e) + pgTAP na CI (`db-tests`).
- **CI:** GitHub Actions — `secrets` (gitleaks), `check`, `build`, `e2e`, `db-tests`, `tauri`.

## Fases do roadmap

| Fase | O quê | Estado |
|------|-------|--------|
| 0 | Fundação: monorepo, CI, threat model, migrações | Concluída |
| 1 | MVP local-first: onboarding, auditoria, geração, calendário, histórias | ⚠ Concluída **em código**; a premissa "local-first" foi **abandonada** pela decisão D-01 (cloud-first) → `SYNC-03` |
| 2 | Conta e cloud: Supabase Auth, RLS, sync | ⚠ Auth+RLS validados; o "sync" é **push-only via outbox**, e o único e2e corre em **modo demo** (`DemoGateway`) → não prova cloud (`E2E-02`). Com D-01 o outbox sai do caminho crítico |
| 3 | IA segura: ai-gateway, quotas, prompts versionados | ⚠ Concluída em código; quota **não** é mensal nem atómica (`AI-02`), é escrita pelo próprio cliente (`QUOTA-01`), e as versões de prompt por operação não são usadas no runtime (`AI-03`) |
| 4 | Integrações: LinkedIn API, CRM | ⚠ Concluída **em código**; o fluxo OAuth→publish não funciona end-to-end (ver `PUB-01` e `LINK-01`) |
| 5 | Modo concierge e monetização (entrega em bloco; billing adiado) | Concluída (sem billing; saldo de créditos do `MemoryStore` é simbólico — `store.ts:810-819`) |
| 6 | Qualidade: correção de bugs (keywords, CTA/hashtags, source), configurações de conta, UX/acessibilidade, IA e LinkedIn reais | Concluída (6.0–6.4) |

> **Como ler esta tabela (auditoria de 2026-09-10):** "Concluída" significa que o
> código existe e a suite local passa (`pnpm test` → 423/423, `typecheck` e `lint` a 0).
> Não significa validação operacional: as Edge Functions não estão deployadas nem
> testadas por execução (`SEC-02`/`PUB-01`), o pgTAP só corre na CI, e nenhum dos fluxos
> que exige produção (login real, sync em 2.º dispositivo, publicação LinkedIn) foi
> validado. Evidência e pendências por item em `docs/issue-tracker.md`.

## Documentos

- [`PRD v2.0`](./ghost-profile-linkedin-prd-v2.md) — requisitos do produto
- [`PLR v2.0`](./ghost-profile-linkedin-plr-agent-loop-v2.md) — roadmap técnico e instruções do agente
- [`docs/issue-tracker.md`](./docs/issue-tracker.md) — registos de ciclo do loop de resolução (quem fez o quê, com prova)
- [`docs/governance.md`](./docs/governance.md) — inventário da aplicação e processo de segurança
- [`docs/threat-model.md`](./docs/threat-model.md) — modelo de ameaças
- [`docs/supabase-setup.md`](./docs/supabase-setup.md) — aplicação do backend na cloud
- [`docs/deploy.md`](./docs/deploy.md) — build web (Vercel) vs desktop, env vars, deploy das Edge Functions
- [`docs/guia-de-testes.md`](./docs/guia-de-testes.md) — como testar cada módulo
- [`docs/progress-log.md`](./docs/progress-log.md) — log de progresso da execução
- [`docs/auditoria-2026-09-10-relatorio.md`](./docs/auditoria-2026-09-10-relatorio.md) + [`-recomendacoes.md`](./docs/auditoria-2026-09-10-recomendacoes.md) — auditoria de 5 especialidades e plano de correção priorizado
- [`docs/auditoria-2026-08-31-relatorio.md`](./docs/auditoria-2026-08-31-relatorio.md) — auditoria anterior (histórico)

## Como começar

**Pré-requisito de configuração:** copiar `.env.example` para `.env.local` e preencher
`VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (o dev server precisa delas para os
módulos de cloud; sem elas a app arranca em modo demo apenas com
`VITE_DEMO_MODE=true`). ⚠ O `VITE_LINKEDIN_CLIENT_ID` que a app lê
(`apps/desktop/src/lib/linkedinConnect.ts:30`) **não consta** do `.env.example` —
ver `docs/deploy.md` para a lista completa e correcta.

```bash
# Instalar dependências
pnpm install

# Desenvolvimento (o mesmo servidor Vite para web e desktop)
pnpm run dev:web      # == dev:desktop == dev : ambos correm `pnpm --filter @ghost/desktop run dev`
pnpm run dev:desktop  # para empacotar como Tauri é preciso Rust toolchain + pnpm --filter @ghost/desktop tauri dev

# Verificar tipos e estilo
pnpm run typecheck
pnpm run lint

# Rodar testes (423) e o e2e (1 spec)
pnpm run test
pnpm run test:e2e
# ⚠ O e2e força VITE_DEMO_MODE=true (playwright.config.ts:30-36) com credenciais fictícias
#   (onboarding.spec.ts:14-15): prova o fluxo de UI e o gate local, mas não toca em Supabase
#   Auth, PostgREST nem no sync de verdade → ver E2E-02 no docs/issue-tracker.md

# Build dos pacotes internos (necessário antes do typecheck/e2e: resolvem-se por dist/)
pnpm --filter "./packages/**" -r build

# Format
pnpm run format
```

## Licença

Privado — todos os direitos reservados.