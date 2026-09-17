# Adendo ao Plano de Correção — Erros Bloqueantes e Desenho Revisto

> Base: auditoria `docs/research/ghost-profile-current-state-integrations-content-2026-09-16.md` ·
> Commit `d45e3c0d5c26caf13cfb6c09a0626d307c69f8d4` · Branch `master` · Data `2026-09-16`
>
> Este documento **não substitui** o plano: corrige-o. Cada correção tem estado explícito
> (`PENDENTE` / `DECIDIDO` / `PRECISA DE DECISÃO`). O agente do IDE não deve avançar para uma
> fase enquanto as correções marcadas `PENDENTE` dessa fase não estiverem aplicadas.

---

## Resumo executivo

A **ordem e a intenção das fases estão corretas**. Cinco instruções da Fase 0 e Fase 1, tal como
escritas, **não podem ser executadas** contra este commit — três delas falhariam em runtime, duas são
impossíveis por desenho. Corrigidas, o valor do plano mantém-se.

| # | Instrução do plano | Veredicto | Correção |
|---|---|---|---|
| 1 | Fase 0.3: `UPDATE ... WHERE status = 'pending' RETURNING` | **NÃO EXECUTÁVEL** | Não existe estado `pending` em `ContentStatus` |
| 2 | Fase 0.4: adicionar FK em `calendar_entries.content_item_id` | **NÃO EXECUTÁVEL SEM BACKFILL** | Há órfãos possíveis; o `ADD CONSTRAINT` falha |
| 3 | Fase 1.1: mover o ciclo para cron server-side | **DEPENDÊNCIA NÃO DECLARADA** | O cron não tem JWT de utilizador; a função exige-o |
| 4 | Fase 3: contacto avança de fase "sem edição manual" | **IMPOSSÍVEL SEM FONTE NOVA** | Sem endpoint oficial de atividade de terceiros |
| 5 | Fase 7: identidade visual entre "gerações de imagem" | **DEPENDÊNCIA INEXISTENTE** | Não existe motor de geração de imagem no repo |
| 6 | Fases 4, 5 e 7 vs `novas-features.md` | **ÂMBITO ENCOLHIDO** | Motor 1→7 e banco de evidências fora do plano |

**Facto adicional:** o plano cita `novas-features.md` como roadmap de origem. O documento **existe** na
raiz do repositório (91 linhas) mas está **fora do Git** — `git status --short` devolve
`?? novas-features.md` no commit `d45e3c0d5c26`. Consequência prática: qualquer trabalho derivado dele
é irreprodutível por outra máquina ou outro agente até ser commitado, e o critério de aceite da Fase 4
aponta para um ficheiro que não existe no HEAD auditado. **Correção:** commitar o documento como parte
do passo 1 da ordem revista, antes de a Fase 4 começar.

**Três divergências materiais entre o roadmap e o plano** — o plano encolheu o âmbito em três pontos
que o roadmap pede explicitamente. Detalhe nas secções §3.1 (Motor 1→7), §3.2 (banco de evidências) e
§3.3 (módulos sem equivalente — Interview, Document-forge, Art-director, Compliance-audit).

---

## 1. Erros bloqueantes e desenho correto

### 1.1 — Fase 0.3: o lock de publicação aponta para um estado que não existe

**Instrução original:** "Um `UPDATE ... WHERE status = 'pending' RETURNING` ou equivalente resolve."

**Erro.** `ContentStatus` é um enum fechado de seis valores, sem `pending`
(`packages/domain/src/entities/content.ts:12-20`):

```
"draft" | "ready" | "approved" | "scheduled" | "published" | "rejected"
```

Um `UPDATE ... WHERE status = 'pending'` afeta **zero linhas sempre**, e no caminho de publicação
devolveria silenciosamente "nada a fazer". O lock pareceria implementado e não travaria nada.

**Segundo erro no mesmo ponto.** O plano localiza o lock no item errado. O risco de duplicação que a
auditoria identificou é **na entrada do calendário**, não no `content_items`: `findDueEntries` filtra
`status === "scheduled"` sobre `calendar_entries` (`apps/desktop/src/lib/scheduler.ts:46-50`), e é essa
linha que duas instâncias da app leriam em simultâneo.

**Terceiro erro.** O lock precisa de recuperação de crash. Um `UPDATE` que marca "em publicação" sem
timestamp deixa o item travado para sempre se o processo morrer a meio. O plano não prevê isso.

**Desenho correto (DECIDIDO).** Migration aditiva, sem alterar o enum do domínio:

```sql
-- 20260917xxxxxx_calendar_publish_lock.sql
alter table public.calendar_entries
  add column if not exists publish_claim_id uuid,
  add column if not exists publish_claimed_at timestamptz;

create or replace function public.claim_due_calendar_entry(p_entry uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claim uuid := gen_random_uuid();
begin
  update public.calendar_entries
     set publish_claim_id = v_claim,
         publish_claimed_at = now()
   where id = p_entry
     and status = 'scheduled'
     and content_item_id is not null
     and scheduled_for <= now()
     and (publish_claim_id is null or publish_claimed_at < now() - interval '10 minutes');
  if not found then
    return null;
  end if;
  return v_claim;
end;
$$;
```

**Justificação de cada cláusula:**

- `status = 'scheduled'` — o estado que `findDueEntries` já usa; o `published` só é escrito depois do
  `x-restli-id` real (`scheduler.ts:99-108`).
- `content_item_id is not null` — replica a pré-condição existente (`scheduler.ts:48`).
- `scheduled_for <= now()` — replica a pré-condição existente.
- `publish_claim_id is null or publish_claimed_at < now() - interval '10 minutes'` — janela de
  recuperação. A chamada ao LinkedIn tem timeout próprio; 10 minutos é folgado sem bloquear retry legítimo.
- `security definer` — o cron corre como `service_role` e o caminho interactivo como utilizador
  autenticado; ambos precisam de chamar a mesma função. Manter `set search_path = public` obrigatório
  (padrão já usado em `is_workspace_member`, `supabase/migrations/20260101000000_base_workspaces.sql:42-54`).

**Publicação atómica é impossível — declarar isso.** Postgres e LinkedIn não partilham transação. Se o
processo morrer entre o `POST /rest/posts` e o `UPDATE`, o post **saiu** e a nossa BD pensa que não.
Nenhum lock resolve isto. Consequência de desenho obrigatória: o caminho de publicação precisa de uma
**chave de idempotência própria** que sobreviva ao crash, e o comportamento correto em caso de timeout é
**marcar erro e avisar**, nunca republicar em silêncio — republicar cria post duplicado no perfil do
utilizador, que é o dano mais visível possível.

**Correção adicional obrigatória (não está no plano).** O `linkedin-publish` aceita hoje `text`
arbitrário sem qualquer chave de idempotência (`supabase/functions/linkedin-publish/index.ts:55,61-63`).
Adicionar `Idempotency-Key` derivada de `calendar_entries.id` e uma tabela de resultados
(`publish_attempts(entry_id, idempotency_key unique, restli_id, status)`) é o que torna o retry seguro.
Sem isso, o lock da Fase 0.3 fecha a duplicação **entre instâncias** e deixa aberta a duplicação
**por retry**, que é a mais provável.

**Critério de aceite corrigido:** dois processos a chamar `claim_due_calendar_entry` para a mesma
entrada, em paralelo, devolvem **um** `claim_id` e **um** `null`. Um processo que morre com a entrada
reclamada liberta-a ao fim de 10 minutos. Um teste de integração prova ambos.

---

### 1.2 — Fase 0.4: a FK falha se houver órfãos, e um dos dois lados não deve ser corrigido como descrito

**Instrução original:** "FK real em `calendar_entries.content_item_id` (hoje sem FK) **e** corrigir
`content_items.story_bank_item_id` sempre `null` no gerador local."

**Erro A — a FK exige backfill.** `calendar_entries.content_item_id` é `uuid` sem constraint
(`supabase/migrations/20260107000000_remaining_entities.sql:20`). Se existir **uma** linha com um
`content_item_id` que já não existe em `content_items`, o `ADD CONSTRAINT` falha e bloqueia a migration
inteira. Não há garantia de integridade histórica — o outbox sincronizava estas tabelas de forma
independente (`packages/sync/src/map.ts:12,14`), e `content_items` tem `on delete set null` para
stories mas nada protege o lado do calendário.

Backfill obrigatório, nesta ordem, numa migration separada da que adiciona a constraint:

```sql
-- Passo 1: neutralizar órfãos (preserva a entrada do calendário; perde só o ponteiro morto)
update public.calendar_entries ce
   set content_item_id = null
 where ce.content_item_id is not null
   and not exists (select 1 from public.content_items ci where ci.id = ce.content_item_id);

-- Passo 2: constraint
alter table public.calendar_entries
  add constraint calendar_entries_content_item_fk
  foreign key (content_item_id) references public.content_items (id) on delete set null;
```

**Escolha de `on delete set null` e não `cascade`:** apagar um post não deve apagar o compromisso
editorial. A entrada mantém-se, marcada sem conteúdo, e o `scheduler` já a ignora por
`contentItemId !== null` (`scheduler.ts:48`) — o comportamento degradado é seguro e já existe.

**Erro B — `story_bank_item_id` não é bug de uma linha.** O plano trata "corrigir o gerador" como
trivial. Não é: `generateFirstDraft` grava `storyBankItemId: null` literal
(`packages/content-engine/src/generate.ts:296`) e **não recebe o ID da história** na sua assinatura de
entrada — recebe só o conteúdo da história (título, contexto, facto, número, categorias). O caller
`StoriesPage.handleTransformToDraft` tem o ID disponível (`story` já é um `StoryBankItem`) mas não o passa
(`apps/desktop/src/StoriesPage.tsx:233-245`).

Correção real: alargar o tipo de entrada de `generateFirstDraft` com `storyId?: string` e propagá-lo,
mais a alteração do caller. **Isto é uma mudança de contrato entre pacotes**, com impacto nos testes
existentes de `packages/content-engine`.

**Erro C — NÃO adicionar `NOT NULL`.** O plano não o pede explicitamente, mas a frase "corrigir...
sempre `null`" convida a essa leitura. Seria errado: `CalendarPage.handleGenerateTopic` gera a partir de
um **tópico**, sem história (`apps/desktop/src/CalendarPage.tsx:318-325`), e o `OnboardingPage` também
(`OnboardingPage.tsx:191`). `story_bank_item_id` **tem de poder continuar `null`**. O que falta é
preenchê-lo **quando existe** história, não torná-lo obrigatório.

**Critério de aceite corrigido:** (a) a migration aplica-se sobre uma base com órfãos sem falhar;
(b) gerar um rascunho a partir do Story Bank produz `content_items.story_bank_item_id` preenchido e
uma query de junção `story → content_item → calendar_entry` devolve a cadeia completa;
(c) gerar a partir de um tópico continua a produzir `null` sem violar nada.

---

### 1.3 — Fase 1.1: o cron server-side não tem como autenticar-se (dependência não declarada)

**Instrução original:** "Mover o ciclo do `setInterval(60_000)` do renderer para uma função agendada
server-side (cron do Supabase ou equivalente)."

**Erro.** O caminho de publicação está desenhado para **autorização por utilizador**, e o cron não tem
utilizador. Cadeia exata:

1. `App.tsx:210` chama `runPublishCycle(..., user?.accessToken)` — o JWT do utilizador é o único
   mecanismo de autorização.
2. `publishToLinkedIn` envia-o como `Authorization: Bearer` (`apps/desktop/src/lib/publishService.ts:56-63`).
3. `linkedin-publish` **exige-o** (`linkedin-publish/index.ts:48-52`) e usa-o para verificar
   `is_workspace_member` **como esse utilizador** (`:66-68,71-72`), o que é o desenho correto.
4. O token do LinkedIn é lido do Vault **com `service_role`** (`:35-37,108-115`), e sem
   `SUPABASE_SERVICE_ROLE_KEY` a função devolve 500 (`:85-87`).

Um cron não tem sessão de utilizador. Reutilizar a função tal como está exigiria forjar um JWT de
utilizador — inaceitável. E uma função de cron que só tenha `service_role` **perde a verificação de
membro**, passando a publicar em qualquer workspace que lhe seja indicado.

**Desenho correto (DECIDIDO).** Função agendada **separada**, autenticada por segredo interno, que
**não reutiliza** o endpoint de publicação sem pensar. Duas decisões explícitas:

**Decisão 1 — quem decide o quê.** O cron não recebe pedidos de ninguém: corre por relógio. Portanto o
seu modelo de autorização é diferente em natureza, não só em forma. A função agendada deve:

- correr com `service_role` e um segredo próprio (`PUBLISH_CRON_SECRET`), recusando qualquer pedido sem
  esse segredo — nunca aceitar JWT de utilizador neste endpoint, para não haver dois modelos de
  autorização no mesmo caminho;
- varrer **todos** os workspaces ativos (é isso que a torna útil), o que exige `service_role` para ler
  `calendar_entries` de outros tenants;
- por cada entrada reclamada, ler o `workspace_id` **da própria entrada** e usar o token do Vault
  **desse** workspace (`linkedin_token_${workspace_id}`). O tenant nunca vem do pedido — vem do dado.

**Decisão 2 — registo de auditoria obrigatório.** Se o cron publica sem utilizador, quem publicou
deixa de estar no JWT. Isso tem de estar na BD, senão a resposta a "o que é que o sistema publicou sem
eu estar a ver?" não existe. Tabela nova:

```sql
create table public.publish_attempts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  calendar_entry_id uuid not null,
  content_item_id uuid,
  trigger text not null check (trigger in ('interactive', 'scheduled')),
  actor_user_id uuid references auth.users (id) on delete set null,  -- null quando 'scheduled'
  idempotency_key text not null,
  status text not null check (status in ('claimed', 'succeeded', 'failed', 'ambiguous')),
  restli_id text,
  error text check (error is null or char_length(error) <= 1000),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (workspace_id, idempotency_key)
);
```

O estado `ambiguous` é o que faltava no plano: cobre o caso de timeout depois de o LinkedIn ter
recebido o pedido. A UI mostra "estado desconhecido — verifica o teu LinkedIn" em vez de "falhou"
(que levaria a republicar) ou "publicado" (que seria mentira).

**Requisitos de deploy a declarar no plano (hoje implícitos):**

1. A função agendada precisa de `SUPABASE_SERVICE_ROLE_KEY`, `LINKEDIN_CLIENT_ID` e
   `LINKEDIN_CLIENT_SECRET` como secrets. Sem `service_role` falha fechado (`:85-87`) — comportamento
   correto, mas o plano tem de o prever ou o cron fica a devolver 500 para sempre.
2. A extensão `pg_cron` (e `pg_net`, se o agendamento for feito por SQL) tem de estar disponível no
   projeto. **Não confirmado em runtime** — verificação: `select * from pg_available_extensions where name in ('pg_cron','pg_net');`
3. `verify_jwt = false` já é o padrão para todas as funções (`supabase/config.toml:415-426`); a nova
   função tem de entrar no mesmo bloco com a mesma disciplina (verificação explícita no corpo).

**Risco novo que o plano não prevê — corrida no refresh de token.** `linkedin-publish` renova o token em
`tryRefreshToken` (`linkedin-publish/index.ts:158-238`) quando faltam menos de 5 minutos para expirar
(`:92`). Com o cron a correr em paralelo com o utilizador, **dois processos podem ler o mesmo
`refresh_token` e renová-lo em simultâneo**. O LinkedIn rotaciona refresh tokens (a função grava o
`newRefreshToken` quando vem, `:216-221`); dois consumos concorrentes do mesmo token invalidam-no e
**quebram a ligação do utilizador**. Mitigação obrigatória: `pg_advisory_xact_lock` por workspace em
volta do refresh, ou renovação proativa centralizada na função agendada — nunca em dois sítios.

**Critério de aceite corrigido:** com a app fechada, uma entrada `scheduled` com `scheduled_for` no
passado é publicada dentro de um ciclo do cron, e existe uma linha em `publish_attempts` com
`trigger = 'scheduled'` e `actor_user_id is null`. Com duas instâncias do cron a correr, sai **um** post.

---

### 1.4 — Fase 3: "sem edição manual do utilizador" é impossível com as fontes que existem

**Instrução original:** "um contacto avança de fase visivelmente na UI conforme o histórico de
interação, sem edição manual do utilizador."

**Erro.** Não existe **nenhuma** fonte automática de interação, e não é lacuna de implementação — é
limite da API. A auditoria confirmou que a API oficial não expõe atividade de terceiros para perfis
pessoais: sem ligações (`docs/linkedin-matriz-campos-escopos.md:31`) e sem métricas por post em conta
pessoal (`:34`). A própria matriz conclui: "CRM continua alimentado pelo utilizador" (`:31`). Logo, um
estado que avança "sozinho" só pode avançar sobre eventos que **alguém** registou. E hoje nem isso
existe: `contact_events` não existe, `last_dm_at` e `comment_activity_started_at` existem no schema
(`supabase/migrations/20260830143654_contact_tier_phase.sql:13-14`) mas **a UI nunca lhes escreve** —
`ContactsPage` grava apenas `lastInteractionAt: null` e nunca o atualiza
(`apps/desktop/src/ContactsPage.tsx:48`).

**Desenho correto (DECIDIDO — opção 1 das decisões registadas).** O utilizador regista a ação num
clique; o sistema avança a fase e calcula os alertas. Fonte de verdade = eventos, fase = derivada.

Schema novo (aditivo; as colunas de fase em `contacts` passam a ser cache derivada, não fonte):

```sql
create table public.contact_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  event_type text not null check (event_type in (
    'observed', 'comment_posted', 'connect_requested', 'connected', 'dm_sent', 'reply_received'
  )),
  content_item_id uuid references public.content_items (id) on delete set null,  -- comentário estratégico feito
  note text check (note is null or char_length(note) <= 1000),
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index contact_events_contact_idx on public.contact_events (workspace_id, contact_id, occurred_at desc);
```

RLS idêntica ao resto: 4 policies por `is_workspace_member(workspace_id)` — o padrão estável do repo
(`20260107000000_remaining_entities.sql:66-82`). **Atenção:** `ownership` é por workspace, não por
utilizador; todos os membros registam e leem eventos do mesmo contacto. É coerente com o resto do
sistema, mas tem de ser uma escolha declarada, porque significa que a "minha relação com este contacto"
é partilhada com a equipa.

Máquina de estados derivada (função pura no domínio, testável sem BD):

```
observed → commenting → connect_requested → connected → relationship
```

Regra de derivação: a fase é a do **evento mais recente por ordem de progressão**, não por data — um
`comment_posted` depois de `connected` não retrocede a fase. Este ponto é onde a implementação
ingénua erra com mais frequência.

**Dois esclarecimentos que o plano precisa de ter escritos:**

1. A "janela de comentário consistente 4–6 semanas" é **regra de negócio parametrizável**, não
   constante de código. Se ficar hardcoded, viola o critério de aceite da própria Fase 6 (nenhum número
   fixo no código) e terá de ser refeita.
2. O alerta de "7 dias sem interação" deve reutilizar a Edge Function `notify` que já existe e está
   provada (`supabase/functions/notify/index.ts`, e `docs/wayfinder/map.md:76` regista proveniência em
   runtime). Criar um segundo canal de notificação seria duplicação.

**Critério de aceite corrigido:** registar "enviei pedido de conexão" num clique move a fase para
`connect_requested` na UI, sem edição manual do campo de fase; a fase **não** retrocede quando se
regista um comentário posterior a uma conexão; e a fase derivada coincide com a cache em `contacts`
(senão há duas fontes de verdade a divergir).

---

### 1.5 — Fase 7: não existe motor de geração de imagem para "manter consistência entre gerações"

**Instrução original:** "Persistir identidade visual entre sessões de geração de imagem, evitando
reiniciar do zero a cada prompt."

**Erro.** Não há geração de imagem no produto. Verificado por três vias: (a) `grep` por
`generate_image|image_generation|dall-e|fal.ai|replicate|stable diffusion` em todo o repo devolve
apenas `ContentTypeSchema` com o valor `"carousel"` (`packages/domain/src/entities/content.ts:22`) e um
teste de maturidade; (b) `media_items` não tem coluna de estilo nem de prompt
(`supabase/migrations/20260905000000_media_items.sql:10-22`); (c) o PRD coloca a geração de imagens
explicitamente fora de âmbito — "Geração automática de imagens/carrosséis (a direção de arte visual
`referencia_imagens_linkedin.md` fica registada como referência, mas a geração de imagem não entra nesta
fase)", `docs/PRD-Motor-Ghost-Profile-v1.2.md:54`.

O `MediaPage` é upload + validação + lista + remoção (`apps/desktop/src/MediaPage.tsx`), e o
`storage` guarda ficheiros (`apps/desktop/src/lib/mediaStorage.ts:37-46`). Não há prompt visual nenhum
para "manter consistente".

**Correção (PRECISA DE DECISÃO).** Três caminhos, e o plano tem de escolher um antes de escrever
qualquer migration:

- **(a) Reduzir o âmbito da Fase 7** a organizar media por workspace (coleções, avatar, capas) e guardar
  uma `visual_identity` (paleta + diretrizes) como **contexto do utilizador para uso manual** — sem
  prometer geração. Cumpre a intenção de "não reiniciar do zero" sem motor de imagem, porque o que se
  persiste é a instrução, não o resultado.
- **(b) Trazer um provedor de imagem para dentro do âmbito**, com novo provedor no `ai-gateway` (a
  arquitetura já suporta múltiplos base URLs, `supabase/functions/ai-gateway/index.ts:174`), nova
  operação no enum (`ai_runs.operation` é `CHECK` fechado, ver nota abaixo), custo por imagem, e o
  respectivo controlo de quota — que hoje mede **tokens**, não imagens
  (`workspaces.ai_quota_used_tokens`, `20260908000000_workspace_quota.sql:20-24`). É uma fase inteira,
  não um item.
- **(c) Adiar a Fase 7** e retirá-la do plano até a decisão de produto sobre geração de imagem existir.

**Nota técnica transversal ao caminho (b):** `ai_runs.operation` tem `CHECK` com lista fechada de 14
operações (`supabase/migrations/20260912000000_ai_runs_operation_check_fix.sql:13-29`). **Qualquer
operação nova — incluindo as que a Fase 2 e a Fase 4 implicam — exige nova migration a alterar essa
constraint**, exatamente por causa do bug F1 documentado no próprio ficheiro (a versão anterior tinha
5 operações e o INSERT falhava, queimando tokens no provedor sem gravar em BD nem quota). O plano não
menciona este acoplamento e é uma armadilha conhecida e já paga uma vez.

---

## 2. Lacunas do plano (não são erros; são omissões que vão doer)

Itens confirmados na auditoria que o plano não endereça em nenhuma fase:

| Lacuna | Evidência | Porque importa antes das fases novas |
|---|---|---|
| **Callback OAuth sem ligação ao utilizador** | `linkedin-oauth-callback/index.ts:72-76` procura por `oauth_state` sem filtro de user/workspace; função pública (`config.toml:415-416`) | Toca credenciais de terceiros. A Fase 2 assenta em dados de perfil. Não houve exploração demonstrada, mas é dívida de segurança no caminho que tudo o resto usa |
| **`authorUrn` vem do cliente** | `publishService.ts:62` envia `authorUrn` opcional; só quando ausente é que o servidor o resolve por `/v2/userinfo` (`linkedin-publish/index.ts:117-129`) | Um caller pode declarar outro autor. Com `w_member_social` a API recusa autor que não seja o dono do token, mas o servidor não devia depender disso: remover o parâmetro do contrato público |
| **Token expirado exige reconexão do utilizador** | `linkedin-publish/index.ts:96-105` marca `expired` e devolve "reconectar" | Com a Fase 1, é o cron a descobrir a expiração, e o utilizador recebe um alerta em vez de um botão. Precisa de decisão: notificar via `notify` |
| **CORS `*` em todas as funções** | `linkedin-publish/index.ts:40-44`, `ai-gateway/index.ts:72-76` | Mitigado por verificação manual de Bearer, mas é superfície a fechar quando se mexer nestas funções (Fase 0.2 mexe) |
| **`fallbackAbout` gera texto genérico apresentável** | `generateArchitect.ts:42-47` | Se esse texto chegar a `published`, o perfil do utilizador fica com texto sintético. O gate não o distingue. Fase 0.5 deveria pelo menos marcar `source` na UI de forma inequívoca |
| **Fuga de bytes no journal/localStorage** | `docs/auditoria-2026-09-15-modulo-media.md:33` (canário com IBAN e password recuperáveis) vs `MediaPage.tsx:17-22` que afirma o contrário | Contradição **não resolvida**. Antes da Fase 7 mexer em media, isto tem de ser reproduzido ou refutado — senão a Fase 7 constrói em cima de uma afirmação possivelmente falsa |
| **`issue-tracker.md:400` (22 tabelas) vs 32 migrations** | auditoria, secção Limitações | O plano põe-no na Fase 1.4 como validação. Deve ser **a primeira coisa** a verificar, não a quarta — porque se o remoto estiver atrás, a Fase 0.1 e 0.2 (que dependem de migrations e de deploy) falham por razão errada e o diagnóstico perde-se |
| **TanStack Router/Query na stack mas navegação por estado** | `package.json:32-33` vs `appState.ts:124` | Está nas "validações pendentes" do plano. Nota: **não é dívida a corrigir agora** — é só uma afirmação de documentação a corrigir (`docs/README.md`) |
| **`novas-features.md` fora do Git** | `git status --short` no commit auditado: `?? novas-features.md` | O roadmap de origem não existe no HEAD. Todo o trabalho que dele deriva é irreprodutível até ser commitado (§0) |

---

## 3. Divergências entre o roadmap e o plano

### 3.1 — Motor 1→7 desapareceu (afeta Fase 5 do roadmap, Fase 4 do plano)

**O que o roadmap pede** (`novas-features.md:56-60`, secção 5):

> "utilizador regista uma experiência no Banco de histórias, sistema oferece os **7 formatos possíveis**
> (post narrativo, post de dados, carrossel, artigo, comentário Tier 1, newsletter, post de mentoria),
> utilizador escolhe **quais** quer e isso **alimenta o Calendário editorial diretamente**."

E na camada de motor fixo (`:19`): "Motor 1→7 (uma história vira sete formatos)".

**O que o plano pede** (Fase 4, ponto 4): "Post escolhido grava no Banco de histórias ou direto no
Calendário." — isto é **1 formato**, não 7, e não há escolha múltipla nem propagação de vários formatos
para o calendário.

**Porque isto importa tecnicamente.** O `ContentTypeSchema` já tem os valores
`"post" | "article" | "carousel"` (`packages/domain/src/entities/content.ts:22`), mas o gerador
determinístico grava `type: "post"` **literal** (`packages/content-engine/src/generate.ts:288`) e o
`ai_runs.operation` tem um `CHECK` fechado de 14 operações
(`supabase/migrations/20260912000000_ai_runs_operation_check_fix.sql:13-29`) onde **não existe** nenhuma
operação por formato. Ou seja: o Motor 1→7 exige (a) operações novas no `ai_runs`, logo migration de
constraint; (b) `ContentType` usado a sério no gerador; (c) `newsletter` e `mentoria` — formatos que
**não existem** no enum atual e precisam de decisão de produto antes de migration.

**Correção (PRECISA DE DECISÃO).** Ou o plano assume explicitamente que a Fase 4 entrega 1 formato e o
Motor 1→7 vira uma fase nova (Fase 4b, depois da 5), ou a Fase 4 absorve a escolha múltipla de formatos.
Não pode ficar ambíguo: é a diferença entre uma tarde e uma fase inteira, e mexe no enum do domínio.

### 3.2 — "Banco de evidências e métricas próprias" não chegou à Fase 2

**O que o roadmap pede** (`novas-features.md:24`, camada de dados): "Banco de evidências e métricas
próprias". E em `:34`: onboarding captura "resultados reais que pode citar".

**O que o plano pede** (Fase 2.1): nicho/Topic DNA, tom de voz, frases banidas, público alvo, nível de
carreira P1–P5 cruzado com nicho. **Falta o banco de evidências e métricas próprias.**

**Porque isto importa.** O `GENERATION_SYSTEM` exige "desenvolvimento" com número/caso/opinião
(`packages/ai-gateway/src/prompts.ts:20`) e o gate penaliza a ausência de número. Hoje o único número que
pode entrar no prompt é o campo `number` da história (`generateAi.ts:52-54`) — vindo do Story Bank, uma
história de cada vez. Não há um repositório de métricas próprias reutilizável (ARR, %, tempo poupado) que
o motor possa citar transversalmente. Sem ele, a Fase 2 entrega personalização de **tom** mas não de
**substância**, e o roadmap pede as duas (`:22-24`).

**Correção (PRECISA DE DECISÃO).** Duas opções: (a) o "banco de evidências" é o Story Bank existente,
com o campo `number` promovido a cidadão de primeira classe e um `evidence_kind` que permita filtrar por
tipo — mudança pequena, reaproveita schema; (b) é uma tabela nova (`workspace_evidence`) com claim,
número, fonte e data — mais trabalho, mais rastreável, e permite ao gate validar que um número citado
tem fonte. A opção (b) é a única que impede o modelo de inventar números, que é o risco real.
**Recomendo (b), com o gate a recusar número sem fonte registada** — mas é decisão de produto.

### 3.3 — Módulos do roadmap sem página equivalente

**O que o roadmap lista** (`novas-features.md:82-87`, secção 7): Interview, Document-forge,
Art-director, Compliance-audit.

**O que o plano faz.** Nenhum destes quatro aparece em nenhuma fase. Dois deles são relevantes para
fases que o plano já tem:

- **Document-forge** (`:85`) — o roadmap nota que "motor já testado, pode alimentar exportações do
  Billing e de relatórios do Analytics/Progresso". Isto liga-se diretamente ao achado da auditoria de que
  o botão "Exportar Relatório" em `AnalyticsPage.tsx:206` só mostra um `toast` e **não exporta nada**.
  Se o motor existe (em `Recursos/`), a Fase 6 do plano devia resolvê-lo reaproveitando-o, em vez de
  remover o botão. **Recomendação: a Fase 0.5 não deve apagar esse botão sem verificar primeiro se
  Document-forge resolve o critério.**
- **Art-director** (`:86`) — o próprio roadmap admite: "não confirmado se o módulo Media já guarda
  identidade visual por utilizador entre sessões". **A auditoria confirmou que não guarda**: `media_items`
  não tem coluna de estilo nem prompt visual (`20260905000000_media_items.sql:10-22`), e não há UI de
  identidade visual. Isto fecha a dúvida do roadmap e reforça §1.5: a Fase 7 não tem motor por trás.

**Dois módulos ficam sem resposta no plano:** Interview (que o roadmap sugere nascer dentro do Concierge,
`:84`) e Compliance-audit (que o roadmap considera fora do produto genérico, `:87`). Nenhum é urgente,
mas o Interview tem uma implicação concreta: o Concierge está hoje declarado como tendo respostas fixas
(`ConciergePage.tsx:707-716`), logo "nascer dentro do Concierge" significa **primeiro** ligar o Concierge
ao `ai-gateway`. Essa ligação não está em nenhuma fase do plano — e é o item pendente `CONC-01` já
rastreado no repo.

---



Para o agente do IDE não gastar tempo a re-verificar:

- **Fase 0.1 é real e persiste.** `PublishDialog.tsx:43-50` chama `onPublished(item.id)` em modo demo, e
  `DashboardPage.tsx:749-754` usa esse callback para `store.updateContentStatus(id, "published")`, que
  enfileira no outbox (`store.ts:859`) — portanto **chega à cloud**, não é só estado de UI. É o achado
  mais grave do conjunto e o plano acertou no diagnóstico e na prioridade.
- **Fase 0.2 é real.** `linkedin-publish` não consulta `content_items`: aceita `text` arbitrário de
  qualquer membro do workspace (`index.ts:55,61-63,133-140`).
- **Fase 2.2 é real.** `voice` é local por desenho declarado em código: `store.ts:605` comenta
  "voice contínua local"; `DEFAULT_VOICE_CONFIG` em `authService.ts:390`.
- **Fase 2.3 é real e exata.** O prompt de `generate_content` recebe só `topic`, `story`, `keywords`,
  `redaction` (`generateAi.ts:67-72`); o servidor não lê `profile_snapshot` nem `voice`. O system prompt
  pede "tom definido pelo utilizador" (`prompts.ts:19`) e o tom nunca é enviado — a divergência
  promessa↔código que o plano corrige.
- **Fase 5 está corretamente diagnosticada como inexistente.** Sem tabela de feedback, sem embeddings,
  sem eventos de escolha (verificado por `grep` em `supabase/**` e `apps/desktop/src`).
- **Fase 6.1 identifica constantes reais:** `AnalyticsPage.tsx:644` ("5.4%"), `:655-656` ("Terça &
  Quinta"), `hookScore` literal em `CalendarPage.tsx:168,192,202,212,372`.
- **Fase 3.1 e 3.2 apontam para schema que existe de facto:** `tier` com CHECK 1..5
  (`20260901000000_security_hardening.sql:91-93`) e `connection_phase` com 5 valores
  (`20260830143654_contact_tier_phase.sql:11-12`).

---

## 4. Correção de dois critérios de aceite que não são verificáveis

O plano exige "o agente do IDE não avança de fase sem o critério de aceite da anterior confirmado".
Dois critérios, tal como escritos, não podem ser confirmados — por isso travariam o plano ou seriam
declarados cumpridos sem prova:

**Fase 2 — "conteúdo visivelmente diferente".** "Visivelmente" não é verificável por um agente.
Substituir por uma asserção binária: um teste de contrato que monta `buildMessages` com dois perfis de
workspace diferentes (nicho/tom distintos) e asserta que (a) o `system` ou o `user` contém os campos
reais do perfil e (b) os dois prompts resultantes **não são iguais entre si**. Isto testa a injeção, que
é o que a Fase 2 entrega; a qualidade do texto é avaliação humana.

**Fase 6 — "todo número visível tem origem rastreável".** Não é verificável por inspeção de olho em 991
linhas de `AnalyticsPage.tsx`. Substituir por um teste automatizado que falha se aparecerem literais
numéricos com `%`/`:`/`/100` fora de constantes de formatação — o mesmo tipo de guarda que já existe no
repo para `bridgeSchema` (`packages/ai-gateway/src/bridgeSchema.test.ts` do contrato).

---

## 5. Ordem de execução revista

Mantém a lógica do plano (risco → dependência), corrige o que está mal encadeado e antecipa as duas
verificações que podem invalidar tudo o resto.

| Ordem | Trabalho | Depende de | Porque nesta posição |
|---|---|---|---|
| 0 | **Verificar o remoto:** migrations aplicadas, versões das 4 funções, `pg_cron`/`pg_net` disponíveis, extensões | — | Se o remoto estiver atrás, todas as migrations novas da Fase 0 vão contra uma base desconhecida. Era o item 4 da Fase 1 no plano; sobe para primeiro |
| 0b | **Commitar `novas-features.md`** (hoje untracked) | — | O roadmap de origem tem de estar no Git antes de qualquer fase que dele derive (§3) |
| 1 | Fase 0.5 + 0.6 (copy e docs) | — | Zero risco, zero dependências, efeito imediato. Nenhum motivo para esperar por migrations |
| 2 | Fase 0.1 (demo não publica) | — | Bug que persiste dado falso na cloud. Correção pequena e independente |
| 3 | Fase 0.2 + contrato de idempotência (§1.1) | 0 | Mexe na função de publicação; fazê-lo **uma vez**, já com `Idempotency-Key` e `publish_attempts`, evita mexer duas vezes |
| 4 | Fase 0.3 (lock na BD) + Fase 1.2/1.3 (estado persistido) | 3 | O lock e o registo de tentativas são a mesma peça de desenho |
| 5 | Fase 0.4 (backfill + FK + `storyId` no contrato) | 0 | Migration com risco de falha por órfãos; precisa do remoto confirmado |
| 6 | Fase 1.1 + 1.4 (função agendada + cron + secrets) | 3, 4 | Só faz sentido com o lock e o contrato de idempotência já em vigor |
| 7 | Fase 2 (voice na BD + injeção no `ai-gateway`) | — | **Paralelizável com 1–6.** É o maior ganho de produto por esforço e não depende de correções da Fase 0 |
| 8 | Fase 3 (CRM + `contact_events` + máquina de estados) | 7 (usa o perfil para os scripts de DM) | Depois do perfil existir, para os scripts de DM terem tom real |
| 9 | Fase 4 (fluxos Comentar/Criar Post) | 5, 7 | Exige FK real (5) e personalização (7) — exatamente como o plano diz |
| 10 | Fase 5 (memória de preferência) | 9 | Precisa que existam escolhas para registar |
| 11 | Fase 6 (Analytics honesto) | 1 | Independente; também pode correr cedo, depois de a copy estar corrigida |
| 12 | Fase 7 | decisão §1.5 | Sem decisão de produto, não começa |
| — | Validações de runtime (OAuth ponta a ponta, `INSERT` em `ai_runs`, TanStack) | 0 | Em paralelo a partir do passo 1 |

**Nota sobre a Fase 2 em paralelo:** se o agente for um só, executar 1–6 antes de 7 faz sentido. Se
houver dois, a Fase 2 é o melhor candidato a paralelo, porque não partilha ficheiros com a Fase 0/1
(mexe em `prompts.ts`, `store.ts`, `ai-gateway/index.ts`) — com uma exceção: **ambas mexem em
`ai-gateway/index.ts`** (a Fase 0.2 mexe na validação do pedido de publicação na função vizinha e a
Fase 2 no prompt). Declarar isso evita conflito de merge silencioso.

---

## 6. Decisões fechadas nesta sessão

| Decisão | Escolha | Consequência |
|---|---|---|
| Por onde arrancar | Corrigir o plano primeiro, depois Fase 0 | Este documento é o primeiro entregável. Nenhum código tocado até às correções 1.1–1.5 estarem aplicadas ao plano |
| Agendamento | Supabase Cron + Edge Function com `service_role` | Obriga a `publish_attempts`, `PUBLISH_CRON_SECRET`, secrets de LinkedIn na função agendada, e mitigação da corrida de refresh (§1.3) |
| CRM | Utilizador regista a ação num clique; sistema deriva a fase | Obriga a `contact_events` e a uma máquina de estados pura no domínio; a janela 4–6 semanas passa a parâmetro |

## 7. Decisões ainda em aberto (bloqueiam fases específicas)

1. **Fase 7 — âmbito** (§1.5): (a) reduzir a organização de media, (b) trazê-la para dentro com provedor
   de imagem, ou (c) adiar. **Bloqueia Fase 7.**
2. **Fase 5 — retenção:** guardar "opções geradas" significa guardar múltiplas saídas do modelo por
   escolha. É preciso decidir retenção e se o conteúdo gerado conta para a quota de tokens (hoje o
   `ai-gateway` conta tokens reais, `index.ts:236`). **Bloqueia Fase 5.**
3. **Fase 3 — ownership:** eventos de contacto são por workspace (equipa partilha) ou por utilizador?
   O resto do sistema é por workspace; a escolha tem de ser declarada, não herdada por inércia.
   **Bloqueia Fase 3.**
4. **Motor 1→7 e banco de evidências** (§3.1 e §3.2): a Fase 4 entrega 1 formato ou 7? O banco de
   evidências é o Story Bank promovido ou tabela nova? **Bloqueia Fase 2 e Fase 4.**
5. **Comportamento em `ambiguous`:** quando o LinkedIn não responde, avisamos e deixamos o utilizador
   decidir, ou tentamos reconciliar por leitura de posts? **Bloqueia Fase 0.3/1.1.**
6. **Concierge ↔ ai-gateway** (`CONC-01`): não está em nenhuma fase, e o roadmap faz depender dele o
   módulo Interview. **Bloqueia a Fase 7 do roadmap, não do plano.**

---

## 8. Não fiz

"Nenhuma alteração de código, migrations, configurações, dados ou secrets foi realizada."

Este adendo é o único ficheiro criado: `docs/research/plano-correcao-adendo-2026-09-16.md`. Todos os
números de linha citados foram confirmados por leitura contra o commit
`d45e3c0d5c26caf13cfb6c09a0626d307c69f8d4`. As afirmações marcadas **NÃO CONFIRMADO EM RUNTIME**
(disponibilidade de `pg_cron`/`pg_net`, estado das migrations no remoto) exigem verificação no ambiente,
não podem ser provadas por leitura estática.