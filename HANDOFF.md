# HANDOFF.md — Ghost Profile · Resíduo F1–F12 (Wayfinder)

**Data:** 13 de Setembro de 2026
**Estado:** WP-01 (F1 provado; F2 provado via fallback Resend; Brevo primário bloqueado por chave inativa). WP-02 e WP-05 sincronizados no master. Migração 20260913120000 aplicada no remoto (28/28). Edge Function notify redeployada (v5) com Brevo primário + Resend fallback. Suíte com 493 testes verdes.
**Projeto:** Ghost Profile (`apps/desktop`, `packages/*`, `supabase/*`)
**Mercado/produto:** ghostwriting LinkedIn pro mercado angolano

---

# 0. PRINCÍPIO CENTRAL

> **Nada se declara fechado sem prova de runtime. "Está no código" não fecha nada.**

Esta sessão inteira nasceu de um problema documental: um relatório de arquitetura descreveu
como corrigidos achados que na verdade só existiam no repositório, não em produção — e as
citações `file:line` desse relatório nem pertenciam à árvore de código certa. O `map.md` e os
bilhetes que se seguiram existem pra não repetir esse erro. Qualquer sessão nova que continue
este trabalho tem de manter essa disciplina: verificar antes de escrever "resolvido".

---

# 1. CONTEXTO DO PRODUTO

Ghost Profile é uma app de ghostwriting para LinkedIn, desktop (Electron/Tauri) + web, com
backend Supabase (Postgres + RLS + Vault + 4 Edge Functions Deno) e um monorepo de pacotes
`@ghost/*` (`domain`, `content-engine`, `ai-gateway`, `analytics`, `concierge`, `linkedin`,
`sync`, `local-store`). O projeto Supabase real é `grpxjyubijnueirmoinp` (`ghost_profile_linkedin`,
região `eu-west-2`).

O trabalho desta sessão não foi escrever código diretamente — foi conduzir um mapa de decisões
(convenção "wayfinder", ver `docs/wayfinder/README.md`) que resolveu o resíduo de uma auditoria
de arquitetura anterior (F1 a F12), e depois acompanhar a execução real feita por um agente com
MCP do Supabase ligado ao projeto.

---

# 2. FICHEIROS A LER AO INICIAR NOVA SESSÃO (ordem sugerida)

1. `docs/wayfinder/map.md` — o mapa, com a secção `Decisions so far` atualizada com as linhas
   desta sessão (ver §4 abaixo — confirmar que todas entraram).
2. `docs/wayfinder/README.md` — convenção do tracker local-markdown.
3. `docs/wayfinder/tickets/WP-01-provar-producao-f1-f2.md` até `WP-09-diagnostico-403-workspace-member.md`
   — todos fechados nesta sessão, cada um com secção `## Answer`. **Ler o WP-01 com atenção
   especial**, é o único cujo fecho ainda depende de testes que talvez não tenham acontecido
   antes desta sessão terminar (ver §5).
4. `docs/adr/0001-persistencia-cloud-first.md` — a única ADR real do repo, decide cloud-first
   e o destino do `local-store`.
5. `docs/relatorio-estado-ghost-profile-v2-2026-09-12.md` — o censo que originou os bilhetes;
   histórico, não fonte de verdade sobre o estado atual (o próprio WP-07, ainda por escrever,
   é quem vai reconciliar isto).
6. `docs/arquitetura-analise-integracoes-2026-09.md` e
   `docs/plano-implementacao-faseado-ghost-profile-v2.md` — **desatualizados em vários pontos**
   confirmados nesta sessão (ex: a arquitetura elogia a eliminação de duplicação via JSR — isso
   nunca foi verdade em produção até este redeploy; o plano v2 tinha uma ordem sugerida que
   contradizia o `blocked_by` dos próprios bilhetes). Não tratar como verdade sem checar contra
   os bilhetes fechados.
7. `supabase/functions/ai-gateway/index.ts`, `packages/ai-gateway/src/index.deno.ts`,
   `packages/ai-gateway/src/prompts.ts` — o ponto de entrada Deno novo, criado nesta sessão.
8. `supabase/functions/linkedin-publish/index.ts`, `packages/linkedin/src/index.deno.ts`.
9. `tsconfig.base.json` — ganhou `"allowImportingTsExtensions": true` nesta sessão.

---

# 3. O QUE FOI DECIDIDO NESTA SESSÃO (resumo dos 9 bilhetes)

| Bilhete | Decisão |
|---|---|
| WP-06 | Cloud-first. `local-store` arquivado (mover pra `attic/`). ADR-001 registada. |
| WP-02 | Sincronizam: `keyword_profiles` (corrigir pull), `billing_request`, `credit_transaction`, `media_item`, `reference_document`, `subscription`, `post_engagement`, `audit_event`. Ficam locais por desenho: `story_suggestion`, `content_gate_result`. `integration_connection` (escrita) fica fora do outbox genérico por desenho de segurança (guarda CSRF/replay própria). Três entidades (`credit_transaction`, `post_engagement`, `reference_document`) precisam de mapeamento novo em `map.ts` antes de sincronizar. |
| WP-03 | Detectar e avisar truncamento (não paginar), até haver sinal real de workspace passando de 1000 linhas. |
| WP-04 | Aceitar a quota de BD como guarda real; rate-limit in-memory é só UX, não segurança. Comentário no código deve refletir isso. |
| WP-05 | `redirect_uri` falha às claras sem `VITE_SUPABASE_URL` (mesmo padrão do erro de `client_id`). Chave canónica de workspace no localStorage é `ghost.workspace` (`appState.ts`); `ghost_current_workspace` migra e sai. |
| WP-01 | Migração `20260912000000` **aplicada e verificada** (14 operações no CHECK, 27/27 migrações, drift zero). `ai-gateway` e `linkedin-publish` estavam a correr código de 15+ dias atrás, sem nenhum import `jsr:@ghost`. **Redeploy feito nesta sessão** (ver §5) — falta confirmar os testes de aceite finais. |
| WP-08 | Nenhum pacote `@ghost/*` foi publicado de verdade no JSR (404 no registo público). Decisão: abandonar JSR como canal, usar import relativo direto a `packages/`. `check:deploy` deve ganhar checagem contra `jsr:@ghost`. |
| WP-09 | Causa raiz do 403 "não és membro do workspace": código deployado antigo criava o cliente Supabase com a `anon key`, `auth.uid()` ficava `NULL`. Corrigido no código atual (cliente com Bearer JWT do usuário). Resolve junto com o redeploy, sem ticket de correção próprio. |

**Ainda aberto:** só o **WP-07** (reconciliar arquitetura, plano v2, issue-tracker e commits com
o código de hoje) — é o último bilhete, e **não deve ser escrito antes dos testes do §5
passarem**, pra não repetir o erro de declarar "fechado" antes de provado.

---

# 4. LINHAS QUE PRECISAM ESTAR NO `map.md` (`Decisions so far`)

Confirmar que todas estas entraram, na ordem em que os bilhetes fecharam:

```
- WP-06 (12/09): cloud-first, local-store arquivado em attic/. Ver ADR-001. Desbloqueia WP-02.
- WP-02 (12/09): sync para keyword_profiles/billing_request/credit_transaction/media_item/
  reference_document/subscription/post_engagement/audit_event; local-por-desenho só
  story_suggestion e content_gate_result; integration_connection escreve fora do outbox por
  desenho de segurança. Desbloqueia WP-03.
- WP-04 (12/09): aceita quota de BD como guarda real, rate-limit in-memory vira só UX. Sem ADR.
- WP-05 (12/09): redirect_uri falha às claras sem VITE_SUPABASE_URL; ghost.workspace vira a
  chave canónica, ghost_current_workspace migra e sai. Sem ADR.
- WP-03 (12/09): detectar e avisar, não paginar por agora — checa se o SELECT bateu em 1000
  linhas, avisa nomeando a coleção. Paginação real só se algum workspace real bater o limite.
- WP-01 (12/09): migração 20260912000000 aplicada e verificada. ai-gateway/linkedin-publish
  redeployados (ver §5 do HANDOFF). Desbloqueia WP-08.
- WP-09 (12/09): 403 confirmado como cliente anon key sem JWT — resolvido pelo redeploy do
  WP-01, sem ticket de correção próprio.
- WP-08 (12/09): nenhum pacote @ghost/* foi publicado de verdade no JSR. Decisão: import
  relativo em vez de JSR. check:deploy ganha checagem contra jsr:@ghost.
```

Se alguma faltar, é porque a sessão terminou antes de colar — colar agora, na ordem certa.

---

# 5. ESTADO REAL DO DEPLOY (confirmar isto primeiro, antes de qualquer outra coisa)

## 5.1 O que já foi feito e verificado

- Migração `20260912000000` aplicada no projeto remoto, CHECK com as 14 operações confirmado
  via `pg_get_constraintdef`.
- Migração `20260913120000_credit_transactions_sync_policy.sql` **aplicada no projeto remoto**
  em 13/09 via `supabase db push`. 28/28 migrações locais batem com o remoto, drift zero.
  Verificado via SQL direto:
  - Coluna `client_operation_id UUID UNIQUE` presente em `public.credit_transactions`.
  - Policies `credit_transactions_insert` e `credit_transactions_update` presentes e ativas.
- `ai-gateway`: redeployada, **versão 5**, `updated_at: 2026-09-12T13:11:00.894Z`. Ponto de
  entrada Deno é `packages/ai-gateway/src/index.deno.ts`. Fix do 403, fix do F1 e rate limiter ativos.
- `linkedin-publish`: redeployada, **versão 3**, `updated_at: 2026-09-12T13:07:36.981Z`. Ponto
  de entrada Deno é `packages/linkedin/src/index.deno.ts`.
- **Rotação de `AI_PROVIDER_API_KEY` (Groq)**: executada em 13/09. Secret no Supabase atualizado,
  `vault.secrets` atualizado. Geração real de headline testada contra Groq (`openai/gpt-oss-120b`)
  com sucesso (HTTP 200). `git grep gsk_` limpo em todo o repositório.
- **WP-02 implementado e commitado (`5deff95`)**: 8 entidades sincronizadas, idempotência ponta
  a ponta em `credit_transaction` com `clientOperationId` gerado em `deductCredits()`. Sincronizado com `origin/master`.
- `notify`: redeployada, **versão 5**, `updated_at: 2026-09-13T13:18:55.324Z`. Implementada arquitetura de envio resiliente:
  Brevo v3 API primária via `fetch` direto + Resend como fallback automático.
  Módulo `supabase/functions/notify/mailer.ts` coberto por testes unitários (`apps/desktop/src/lib/notifyMailer.test.ts`)
  com validação dos cenários de falha do Brevo, falha de ambos, e exceções de rede.
- **F2 provado via fallback em produção (13/09)**: Secrets aplicados via `supabase secrets set --env-file .env.secrets`.
  Chamada real autenticada executada contra `https://grpxjyubijnueirmoinp.supabase.co/functions/v1/notify`.
  Os logs do Supabase (`function_logs`) confirmam o fallback em runtime:
  1. Tentativa Brevo: HTTP 401 (`"Key not found"` — chave requer ativação na conta Brevo).
  2. Fallback automático para Resend acionado imediatamente.
  3. Resend enviou o email com sucesso (HTTP 200).
  4. Resposta da função: `{ "sent": true, "channel": "email", "provider": "resend" }`.
  **Ressalva registada**: O Brevo como primário ainda não foi provado a funcionar — chave requer ativação no painel Brevo; até lá, 100% do tráfego real passa pelo Resend, não pelo desenho primário/fallback como pretendido.
- **WP-01 fechado com ressalva**: F1 provado de ponta a ponta; F2 provado via fallback.
- **Qualidade do monorepo**: 493/493 testes passando em 9 pacotes; `pnpm run typecheck` com zero erros.

## 5.2 Resíduo e Diagnóstico Atualizado (13/09)

1. **Chave Antiga da Groq**:
   - Chave nova ativa e testada. Revogação da chave antiga na consola da Groq (`console.groq.com/keys`)
     pendente de clique humano pelo operador.
2. **Ativação da Chave Brevo**:
   - A chave configurada no `.env.secrets` retornou 401 na API da Brevo. Quando o operador gerar uma
     chave API v3 ativa no painel da Brevo, o envio primário passará a ser por ela; até lá, o fallback
     para Resend mantém o serviço de email 100% operacional.
3. **`linkedin-oauth-callback`**:
   - Permanece versão 7 de 11/09. Teste de sanidade do fluxo OAuth pode ser realizado oportunamente.

---

# 6. PRÓXIMOS PASSOS PRIORITÁRIOS

1. Operador revoga chave antiga da Groq em `console.groq.com/keys`.
2. Opcional: gerar chave transacional ativa no painel da Brevo se desejar usar Brevo como primário antes do Resend.
3. Confirmar o `map.md` por inteiro.
4. Só então escrever o **WP-07** — reconciliar arquitetura, plano v2, issue-tracker e commits com o estado real.
5. Mover `packages/local-store` para `attic/local-store` e limpar comentários obsoletos (WP-06).

---

# 7. PROTOCOLO PARA NOVA SESSÃO

1. Ler este HANDOFF.md.
2. Ler `docs/wayfinder/map.md` e confirmar que as linhas do §4 estão todas lá.
3. Ler os 9 bilhetes fechados, na ordem do §3.
4. Rever o resíduo do §5.2 antes de qualquer trabalho novo — não assumir que passaram só
   porque o deploy teve sucesso.
5. Se os testes passarem: atualizar o WP-01, escrever o WP-07, só depois abrir qualquer plano
   de correção de código novo.
6. Se algum teste falhar: não empurrar pra frente — o achado vira ticket próprio (mesmo padrão
   do WP-09 nesta sessão), documentado com causa raiz antes de qualquer tentativa de correção.
7. Toda ação com efeito de produção (deploy, `db push`, `secrets set`, rotação de credenciais,
   publicação real no LinkedIn) continua exigindo autorização explícita do operador — nenhum
   agente decide isso sozinho, mesmo tendo acesso técnico via MCP.
8. Nenhuma citação `file:line` deve ser tratada como válida sem confirmar contra o `HEAD` atual
   do repositório — é a lição mais cara desta auditoria inteira.

---

# 8. REGRAS DE OURO DESTA SESSÃO

1. Prova de runtime antes de "fechado" — sempre.
2. Decisão de produto (cloud-first, o que sincroniza, o que fica local) não se infere, se
   pergunta — quando a ambiguidade for real, parar e perguntar, não assumir.
3. Ações com efeito externo são sempre humanas, mesmo com MCP disponível.
4. Mensagem de commit descreve o que o commit contém de verdade — não o que se pretendia fazer.
5. Um bilhete fecha com o que se encontrou, mesmo quando é pior do que a hipótese de trabalho —
   o WP-01 é o exemplo: a resposta certa não foi "confirmado", foi "está pior do que
   pensávamos, e aqui está exatamente o que falta".
