# Handoff — Ghost Profile: Design System (entrega e estado)

> Resumo condensado da sessão para um agente fresco continuar o trabalho.
> Workspace: `C:\Dev\ghost-profile-linkedin_v1` (monorepo pnpm, root `ghost-profile-linkedin`).

## Visão geral

- A aplicação real é **Tauri 2 + React + Vite + Tailwind v3** em `apps/desktop`.
- Packages de workspace: `domain`, `analytics`, `content-engine`, `ai-gateway`, `concierge`, `linkedin`, `local-store`, `sync`.
- O antigo Next.js `sindicate_Linkedin` **foi removido** (já não existe).

## Estado: design system entregue e verificado ✅

A tarefa principal está **concluída**. As **15 páginas reais** (login, onboarding, dashboard, calendário editorial, banco de histórias, contactos, leads, analytics, the architect, billing, admin, media, concierge, progresso, definições) aplicam o design system GHOST de forma consistente. Fases 0–4 concluídas; a **Fase 4 foi auditada duas vezes limpa** pelo supervisor.

## Desenho (fixo, não negociável)

- **Dark-only**.
- Base grafite `#111417`.
- Primário "Aged Gold" `#dac76a` (`bg-primary text-primary-foreground`, fore `#393000`).
- Secundário oliva `#c1cab3` (`bg-secondary text-secondary-foreground`, fore `#2b3323`).
- Superfícies `bg-surface` / `bg-surface-container`; texto `text-on-surface`/`text-on-surface-variant`; bordas `border-outline-variant`.
- `radius: 0`; sem `shadow-*` / `backdrop-blur` / gradientes.
- Alertas/erros em **ocre/oliva** (`text-[#e4c56a]`/`bg-[#3a2f0a]`) com `border-l-[3px]`; **nunca vermelho puro**.
- Títulos Libre Caslon (`font-serif`), corpo Hanken (`font-sans` default), métricas/labels `font-mono text-xs uppercase tracking-widest`.
- Ícones Lucide via `import Icon from "./components/Icon"` (`strokeWidth={1.5}`, `aria-hidden`) — sem emojis, sem Material Symbols.
- Árvore fixa da Sidebar (`src/components/Sidebar.tsx`):
  - **Visão Geral**: Dashboard, Progresso
  - **Conteúdo**: Calendário editorial, Banco de Histórias, The Architect, Concierge
  - **Rede & Growth**: Contactos, Leads, Analytics
  - **Conta**: Media, Billing & Upgrade, Definições, Admin
- Rebrand total para **Ghost Profile** — sem vestígios do nome antigo (grep `Sindicate|Syndicate` em `apps/desktop/src` = 0). Sem azul LinkedIn (`#0077b5`) nem Material Symbols.

## Follow-ups corrigidos (estavam a bloquear o `pnpm build`)

1. **Contactos — prioridade alta/média/baixa**: `ContactPrioritySchema` em `packages/domain/src/entities/contact.ts` mudou de `["standard","high","critical"]` para `["high","medium","low"]` (default `"medium"`). Propagou a referências antigas em:
   - `apps/desktop/src/lib/store.ts` (516, 858)
   - `apps/desktop/src/lib/store.test.ts` (274, 277, 279)
   - `apps/desktop/src/lib/networkingSuggestions.test.ts` (15)
   - `packages/local-store/src/repositories.ts` (543)
   - `packages/domain/src/maturity/compute.ts` (224, 270)
   - `packages/domain/test/maturity.test.ts` (171, 177)

   Todas corrigidas. Testes de domínio 143/143 passam.

2. **`@ghost/analytics` não rebuilt** por falta do binário `tsup` no `node_modules`; reparado com `pnpm install` (o `packages/analytics/node_modules/tsup/dist/cli-default.js` voltou a existir). Build do analytics agora EXIT 0.

3. **`aiBridge.ts`** (WIP untracked) referenciava `AiGatewayRequestSchema`/`AiGatewayResponseSchema` inexistentes. Criados em `packages/ai-gateway/src/bridgeSchema.ts` (zod) e reexportados em `packages/ai-gateway/src/index.ts`; adicionado `zod` às deps de `@ghost/ai-gateway`. O contrato R5 (validado pelo `aiBridge.test.ts`) envia o corpo do pedido **sem `accessToken`** (o token vai no header `Authorization`). Nota: usei `operation: z.string().min(1)` porque o `z.enum` importado cross-package rebentava a geração de `.d.ts` (`TS2589`); o conjunto de operações continua rígido no tipo `AiOperation` (domain) e validado server-side.

## Verificação (todas EXIT 0)

- `pnpm run build` (produção completa)
- `pnpm run typecheck` (todos os packages + desktop)
- Testes desktop: 98/98
- Testes domain: 143/143
- `vite build`

## Estado do processo

O dev server antigo (detinha a **porta 1420**, PID 16964 + esbuild 1748) foi **morto** e **reinicializado**. O dev server atual corre em background: `VITE v6.4.3 ready → http://localhost:1420/`. Comando: `pnpm --filter @ghost/desktop run dev`.

## Notas / pontos conhecidos

- `aiBridge.ts` e o seu teste usam as novas schemas.
- O alias `brand`/`brand-accent` ainda existe em `apps/desktop/tailwind.config.js` mas **sem uso** no src (grep `bg-brand|text-brand|ring-brand|brand-accent` = 0) — pode ser removido como limpeza futura.
- Restam intencionalmente `rounded-none` (spinner) e `bg-black/40` (backdrop de modal) no src.
- `packages/domain/src/billing/plans.ts` tem cores de badge não-GHOST não renderizadas nas páginas editadas (se forem usadas, migrar para tokens GHOST).

## Referências-chave

- Tokens: `apps/desktop/tailwind.config.js`
- Globals: `apps/desktop/src/styles.css`
- Primitivos: `apps/desktop/src/components/ui.tsx`
- Ícones: `apps/desktop/src/components/Icon.tsx`
- Shell: `apps/desktop/src/App.tsx`
- Sidebar: `apps/desktop/src/components/Sidebar.tsx`
- Domínio: `packages/domain/src/entities/contact.ts` (prioridade), `lead.ts` (LeadStatusSchema 6 estados), `billing/plans.ts`
- Contrato R5: `packages/ai-gateway/src/bridgeSchema.ts`

## Suggested skills

- `code-review` — revisar as alterações entregues vs a spec/issue (Standards do repo + Spec).
- `diagnosing-bugs` — se surgir algum problema em runtime.
- `domain-modeling` — para documentar a mudança de modelo (prioridade alta/média/baixa) ou a decisão do contrato R5.

## Próximo passo sugerido

- Confirmar o arranque real da app (fora do sandbox, se necessário).
- Correr `code-review` sobre o diff dos últimos commits.
- Concluir os itens de polish: remover o alias `brand`, migrar os badges de `billing/plans.ts`.
