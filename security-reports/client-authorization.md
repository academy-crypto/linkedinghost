# Client Authorization — Ghost Profile LinkedIn

**Auditoria:** AUDITOR LOOP · Iteração 1 · Data: 2026-09-01
**Método:** leitura direta de `apps/desktop/src` + packages; nenhum teste de
exploração contra o projeto Supabase real.

## Contexto do produto

Não existe sistema de billing/assinatura real neste produto. `Subscription` é
uma entidade de domínio e existe a tabela `subscriptions` com RLS, mas **não há
checkout, Stripe, nem verificação de plano no backend**; a UI não renderiza
selo "Pro Account"/"Plano Foco PRO" (pesquisa por `Pro|Premium|plano|foco|
assinatura|billing|stripe|checkout` nos `.tsx` não encontrou esses termos).
Seguindo a nota de escopo da auditoria, qualquer referência a plano é tratada
como pendência de limpeza de UI, **não** como bypass de autorização.

## Achados

### CA-01 · INFORMAÇÃO — Autorização principal é apenas client-side (RF-01)

- **Estado:** Reproduzida com segurança (código).
- **Críticidade:** Informativa (com ressalva — ver análise).
- **Arquivos:** `apps/desktop/src/App.tsx`, `lib/appState.ts`, `lib/authService.ts`.
- **Descrição:** `App.tsx` só renderiza as páginas se `user` existir no estado
  Zustand (RF-01: "nada é mostrado sem sessão"). O `user` vem de
  `authService.signIn()`: com cloud configurada devolve o `SessionUser` do
  Supabase Auth real; sem cloud, entra em **modo demo** com
  `DEMO_USER_ID = "00000000-0000-4000-8000-000000000001"` para **qualquer**
  email/password não vazios.
- **Análise adversarial:** um utilizador poderia chamar `setUser({...})` no
  console devtools para forçar `user` e ver as páginas? Sim — o gate é só de
  interface. Porém **o que as páginas fazem é local (MemoryStore) ou vai para o
  Supabase com RLS**; sem um token de sessão real, qualquer operação de dados
  na cloud é bloqueada por RLS (o sync só envia com `accessToken`). Ou seja: o
  bypass de UI não dá acesso a dados de outros utilizadores — apenas mostra
  ecrãs vazios/local.
- **Impacto:** Baixo. Nenhum dado de outro utilizador é alcançável via UI
  (a proteção real é o RLS). O risco real do modo demo é o **auto-login** com
  identidade fixa (ver AA-02 em authentication-audit.md).
- **Correção recomendada:** manter; documentar que o gate de UI não é fronteira
  de segurança. Eventualmente, persistir a sessão do Supabase (hoje o token
  fica só em memória e perde-se no reload).
- **Risco residual:** Baixo (RLS é a fronteira real).

### CA-02 · NÃO-ACHADO — Sem roles/planos/permissões no cliente

- **Estado:** Não reproduzido.
- **Arquivos:** `packages/domain/src/entities/*`, `apps/desktop/src/lib/store.ts`.
- **Descrição:** Não existe `isAdmin`, `isPremium`, role, plano ou flag de
  assinatura em `localStorage`/`sessionStorage`/cookies/estado global que gate
  funcionalidade. O domínio tem `SubscriptionPlanSchema`/`SubscriptionStatusSchema`
  mas não há código que leia essas flags para bloquear/libertar funcionalidade.
- **Veredito:** Não há "mudar free→premium" ou "mudar user→admin" porque não
  existem esses conceitos ativos no cliente.

### CA-03 · NÃO-ACHADO — Sem segredos ou tokens em storage do cliente

- **Estado:** Não reproduzido.
- **Arquivos:** `apps/desktop/src/lib/authService.ts`, `lib/syncService.ts`.
- **Descrição:** O `accessToken` do Supabase fica apenas em memória (Zustand
  `SessionUser.accessToken`), nunca em `localStorage`/`sessionStorage`/cookies.
  `import.meta.env.VITE_SUPABASE_ANON_KEY` e `VITE_SUPABASE_URL` são as únicas
  env vars usadas no cliente (públicas por design). `AI_PROVIDER_API_KEY` **não**
  é lida do cliente (`providerFromEnv` usa `process.env`, ausente no browser →
  MockProvider; verificado em `packages/ai-gateway/src/providers.ts` e no teste
  `providerFromEnv é seguro no browser`).

### CA-04 · INFORMAÇÃO — Botões/rotas escondidas sem bloqueio real no backend

- **Estado:** Reproduzida com segurança (código).
- **Críticidade:** Informativa.
- **Arquivos:** `apps/desktop/src/App.tsx`, páginas `*.tsx`.
- **Descrição:** a navegação é uma lista de páginas renderizadas por
  `page === ...`; não há "rota escondida" sensível. A "Publicar" (RF-05) exige
  confirmação explícita (checkbox) na UI **e** `confirmed: true` no
  `publishService`/`createPost` (backend/domínio) — sem token, opera em modo
  demo e **não fabrica sucesso real** (devolve `demo: true`).
- **Impacto:** Nenhum. A confirmação de publicação é reforçada no código, não
  só na UI.

### CA-05 · BAIXO — IDs e parâmetros controláveis pelo utilizador (sem abuso)

- **Estado:** Reproduzida com segurança (código).
- **Críticidade:** Baixa.
- **Arquivos:** `apps/desktop/src/lib/store.ts`, `packages/sync/src/gateway.ts`.
- **Descrição:** `workspaceId` e `id` vêm de inputs da UI/onboarding e são
  usados nas chamadas ao store e ao sync. Um utilizador pode forjar
  `workspaceId` de outro workspace no payload do outbox, mas o **SupabaseGateway
  envia com o `accessToken` da sessão** e a **RLS** (`is_workspace_member`)
  bloqueia o upsert cruzado. O `map.ts` (`tableFor`) é uma tabela fixa
  (`ENTITY_TABLES`) — não permite apontar para tabelas arbitrárias.
- **Impacto:** Nenhum na cloud (RLS); localmente só afeta a própria memória.

## Resumo

| ID | Severidade | Título | Estado |
|---|---|---|---|
| CA-01 | Informativa | Gate de autenticação só na UI (modo demo) | Reproduzida |
| CA-02 | — | Sem roles/planos/flags no cliente | Não-achado |
| CA-03 | — | Sem tokens/segredos em storage | Não-achado |
| CA-04 | Informativa | Botões "escondidos" sem bloqueio real | Reproduzida (sem impacto) |
| CA-05 | Baixa | IDs/parâmetros manipuláveis (bloqueados por RLS) | Reproduzida (sem abuso) |

**Conclusão:** a autorização de cliente não é a fronteira de segurança; a
fronteira é a RLS + Edge Functions. Nenhum achado crítico ou alto neste track.
O único ponto digno de nota é o **modo demo** (auto-login local sem validação),
tratado em authentication-audit.md (AA-02).
