# Plano de Implementação — Módulos Pendentes

**Data:** 2026-09-04
**Objetivo:** fechar os gaps da comparação com a antiga (`docs/comparacao-sindicate-vs-ghost.md` §4)
**Ordem natural:** dependências primeiro — o agendamento depende de conteúdo + calendário + token LinkedIn
(já existentes); o email depende do agendamento (notificações de publicação); o resto é independente.

---

## Estado atual (já concluído)

| Módulo | Commit | Estado |
|---|---|---|
| Leads (Lead Magnet) | `d99ad95` (outra sessão) | ✅ |
| Analytics (CSS/SVG) | `bfe439d` | ✅ |
| The Architect (headline/about/hashtags) | `77aea63` | ✅ |
| Billing/Upgrade + Admin | `bc23f5b` | ✅ |

---

## Fase 1 — Scheduled Publishing (agendamento automático) ← **PRÓXIMO**

**Gap:** a antiga tinha cron `/api/cron/publish-scheduled` (5 min). O atual só publica
manualmente com confirmação (RF-05), sem ciclo automático.

### Decisão de produto (RF-05 vs automático)
Mantemos o **RF-05** como requisito: o ciclo automático só publica entradas marcadas
`status = "scheduled"` (decisão explícita do utilizador de agendar). Entradas `draft`
nunca são publicadas. Em modo demo (sem token LinkedIn) o ciclo **não fabrica sucesso**:
regista o erro de "sem token" e deixa a entrada pendente — coerente com o `publishService`
existente (devolve `demo: true`, mas o scheduler trata demo como não publicado na cloud).

### Passos
1. **Domain** (`entities/calendar.ts`): adicionar `publishedAt` e `publishError` opcionais
   ao `CalendarEntrySchema` (v9) — para a UI mostrar quando foi publicado e erros de tentativa.
2. **local-store**:
   - `schema.ts`: SCHEMA_VERSION = 9 + migração incremental (`ALTER TABLE calendar_entries
     ADD COLUMN published_at`, `ADD COLUMN publish_error`) + colunas no CREATE TABLE.
   - `repositories.ts`: `CalendarRepository.entriesDue(workspaceId, now)` (status=scheduled
     AND scheduled_for <= now) e `markPublished(id, publishedAt, error?)`.
3. **Sync/Supabase**: `calendar_entry` já mapeado; nova migração
   `20260904000000_scheduled_publish.sql` (ALTER TABLE + colunas; sem mudança de RLS).
4. **Desktop — `lib/scheduler.ts`** (função pura, testável):
   - `findDueEntries(store, workspaceId, now)` — entradas scheduled com `scheduled_for <= now`
     e `content_item_id` presente.
   - `runPublishCycle(store, workspaceId, publishFn, now)` — para cada due entry: carrega o
     `ContentItem` (deve estar `approved`/`scheduled`), chama `publishToLinkedIn`, atualiza
     `calendar_entry → published` + `publishedAt`, e `content_item → published` (publishedAt).
     Falhas registam `publishError` e mantêm `scheduled` (retry no próximo ciclo).
5. **CalendarPage**: botão "Agendar" (data/hora) → `status: "scheduled"`; mostrar badge
   publicado/erro/pendente.
6. **App.tsx**: `useEffect` com `setInterval` (60 s) → corre o ciclo quando há sessão +
   workspace. Limpa o interval no unmount.
7. **Testes**: `lib/scheduler.test.ts` (due filter, ciclo feliz, erro sem token, retry),
   testes existentes atualizados para schema v9.
8. Commit → branch.

**Critério de aceite:** entradas agendadas para o passado publicam-se sozinhas no ciclo
(em demo: ficam pendentes com `publishError`), entradas futuras não; conteúdo publicado fica
`published`; testes verdes; typecheck/lint limpos.

---

## Fase 2 — Email transacional (Resend)

**Gap:** a antiga tinha email de welcome/notificações via Resend; o atual não envia nada.
**Depende de:** Fase 1 (notificação de publicação falhou/sucesso usa o resultado do ciclo).

### Passos
1. Novo pacote `@ghost/notifications` (ou lib no desktop): cliente mínimo de email
   (Resend API) com `sendEmail(opts)` — apenas server-side; em desktop demo, log local.
2. Disparos: boas-vindas pós-registo, notificação de publicação (sucesso/falha) no fim de
   cada ciclo do scheduler.
3. Config via env/Vault (`RESEND_API_KEY`, `RESEND_FROM`), nunca no bundle.
4. Testes unitários (mock do fetch) + docs.

---

## Fase 3 — Media Upload (Cloudinary / Supabase Storage)

**Gap:** a antiga tinha upload de avatar/comprovativos (Cloudinary); o atual não tem upload.
**Depende de:** nada (independente).

### Passos
1. Desktop (Tauri): file picker + preview (avatar, imagens de posts).
2. Persistência: local-first (ficheiro em `dataDir/media/`) + sync opcional para Supabase
   Storage com RLS.
3. Domínio: entidade `media_item` (id, workspaceId, kind, mime, size, localPath,
   remoteUrl?, createdAt) + repo + sync map + migração Supabase.
4. UI: botão de upload no Settings/Dashboard, mostrando thumbnail.
5. Testes + commit.

---

## Fase 4 — Tema claro/escuro

**Gap:** UI só em modo claro; a antiga tinha toggle.
**Depende de:** nada.

### Passos
1. Zustand: `theme: "light" | "dark"` no appState + persistência (localStorage).
2. CSS: variáveis de tema (cores existentes via classes slate; alternar `class="dark"` no
   root + variantes dark nos componentes principais).
3. Toggle no header; respeitar `prefers-color-scheme` por defeito.
4. Commit.

---

## Fase 5 — Rate limiting por utilizador

**Gap:** a antiga tinha rate limit in-memory ineficaz (userId 'anonymous').
**Depende de:** nada.

### Passos
1. No desktop local-first o abuso real é server-side: reforçar nas Edge Functions
   (ai-gateway) com rate limit por JWT (ex: 10 req/min) além da quota de tokens existente.
2. Camada local: throttle nas chamadas de IA do desktop (evitar spam acidental) —
   `AiGateway` já tem quota; adicionar janela deslizante simples.
3. Testes + commit.

---

## Risco / decisões abertas

- **RF-05 vs automático**: este plano mantém agendamento explícito (decisão explícita =
  confirmação). Se o negócio quiser agendamento 100% sem supervisão, é mudança de produto.
- **Email/Media dependem de credenciais** (Resend, Cloudinary/Supabase Storage): implementar
  com mode demo por defeito; credenciais só via Vault/env server-side.
- **Push**: continua a ser manual (sandbox sem rede) — `git push origin <branch>`.
