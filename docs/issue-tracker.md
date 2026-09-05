# Issue Tracker — Ghost Profile LinkedIn (resolution loop v2)

Rastreador operacional do loop de resolução definido em
`docs/ghost-profile-linkedin-plr-agent-loop-v2.md`, contra o relatório
`relatorio de problema.md`. Ponto de referência `2048ed0`; estado analisado `HEAD e95ae72`.

Regras-chave aplicadas: **um ID por commit**; nunca declarar testes aprovados sem
execução real; segredos nunca no repositório/renderer/bundle/docs; fronteira
server-side para LinkedIn/Resend; design system GHOST.

---

## Passo 0 — Verificação de estado remoto (obrigatório, antes do 1.º ciclo)

- **Comando:** `git fetch origin` (exit 0) → `git log origin/master -1` vs `git log HEAD -1` → `git merge-base --is-ancestor e95ae72 origin/master`.
- **HEAD:** `e95ae72 feat: migração seletiva A→B + LinkedIn Auth com OAuth real`
- **origin/master:** `e95ae72` (idêntico) · `git rev-list --left-right --count origin/master...HEAD` = `0  0`.
- **Resultado:** **`e95ae72` JÁ ESTÁ PUBLICADO em `origin/master`** (remoto `https://github.com/academy-crypto/linkedinghost.git`).
- **Consequência (Passo 0):** o remoto contém hoje o claim falso de publicação LinkedIn e as **credenciais de teste expostas em commits publicados**. Ordem de trabalho alterada: **hotfix isolado de `SEC-01` primeiro**, antes da fila P0→P1→P2 normal.
- **Comunicação ao operador:** o histórico remoto contém segredo exposto. Remover do working tree **não** remove do histórico; **rotação/revogação é obrigatória** (governance.md:34 "Rotação imediata de qualquer chave exposta"). Purge de histórico (`git filter-repo`/BFG + force-push) é operação destrutiva e **requer aprovação humana explícita** — não executada por este agente.

---

## Registos de ciclo

### Ciclo 2026-09-05-1324 — ENV-01
- **Problema:** `node_modules` corrompido por locks Windows / EPERM no `pnpm install`, bloqueando toda a verificação por execução (typecheck/lint/testes).
- **Causa confirmada:** à data do relatório, o bloqueio era real. No estado atual, os locks já não se reproduzem (o `node_modules` problemático foi movido para `_lixo_modulos/`), permitindo instalação limpa.
- **Ficheiros alterados:** nenhum (diagnóstico de ambiente).
- **Alteração realizada:** execução das verificações reais.
- **Commit:** n/a (sem alteração de código).
- **Testes adicionados/atualizados:** n/a.
- **Comandos executados:**
  - `pnpm install` → **exit 0** (341 pacotes, 15.8s; "Done").
  - `pnpm --filter "./packages/**" -r build` → **exit 0** (8 libs com `dist/*.d.ts`).
  - `pnpm typecheck` → **exit 0** (9 pacotes, incl. desktop). *Nota: requer build prévio das deps do workspace — os pacotes resolvem-se via `dist/index.d.ts`.*
  - `pnpm lint` → **exit 0** (0 erros, 9 warnings pré-existentes de imports não usados).
  - `pnpm test` → **exit 0** — **408/408 testes passam** (domain 143, local-store 58, content-engine 21, ai-gateway 46, analytics 10, concierge 4, sync 7, linkedin 17, desktop 102).
- **Resultado:** o claim do commit "408 testes 100% pass" está **confirmado por execução**. ENV-01 deixa de bloquear verificação.
- **Riscos/regressões avaliados:** nenhum código alterado.
- **Bloqueios:** execução **E2E (Playwright)** ainda não confirmada (browsers podem não estar instalados) — tratada no ciclo `E2E-01`, não bloqueia verificação unit/typecheck/lint.
- **Próximo passo:** hotfix `SEC-01` (obrigatório por Passo 0).

---

## Tabela de estado

| ID | Problema | Prioridade | Estado |
|---|---|---:|---|
| ENV-01 | `node_modules` corrompido / EPERM | P0 | **resolvido** (install/typecheck/lint/test reais; E2E pendente) |
| SEC-01 | Credenciais e URLs sensíveis commitadas | P0 | em análise |
| SEC-02 | Resend no renderer | P0 | aberto |
| SEC-03 | Detritos `.dsh` e scripts one-off | P0 | aberto |
| PUB-01 | Token LinkedIn não chega à publicação | P0 | aberto |
| SYNC-01 | `createWorkspace` sem outbox | P1 | aberto |
| SYNC-02 | Outbox incompleto para entidades | P1 | aberto |
| SSI-01 | SSI diário ausente/incompleto | P1 | aberto |
| E2E-01 | Texto fantasma no onboarding E2E | P1 | aberto |
| UI-01 | Azul LinkedIn proibido | P1 | aberto |
| UI-02 | Sombras proibidas | P1 | aberto |
| UI-03 | `rounded-full` em avatares | P1 | aberto |
| MEDIA-01 | Media sem outbox e `localPath` truncado | P2 | aberto |
| RBAC-01 | Papel `owner` hardcoded | P2 | aberto |
| DATA-01 | Quotas 50k/100k divergentes | P2 | aberto |
| IDEM-01 | Idempotência apenas em memória | P2 | aberto |
| TEST-01 | pgTAP sem casos approver/billing | P2 | aberto |
| CRM-01 | Mapa de enums ausente | P2 | aberto |
| ADMIN-01 | ApproachGuard não visível | P2 | aberto |
| METRICS-01 | Métricas apenas manuais/zero | P2 | aberto |
| CLEAN-01 | Theme morto | P3 | aberto |
| CLEAN-02 | Workspace duplicado | P3 | aberto |
| CLEAN-03 | Loop de notificações duplicado | P3 | aberto |
| DOC-01 | Comentário obsoleto | P3 | aberto |
