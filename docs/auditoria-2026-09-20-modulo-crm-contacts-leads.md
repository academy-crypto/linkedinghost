# Auditoria de módulos — 2026-09-20 — CRM: Contactos & Leads

**MÓDULO ATIVO:** Contactos (CRM de networking) + Leads (funil de captação) — entidades mais
recentes do produto, alvo definido para esta sessão.

## Módulo

- `apps/desktop/src/ContactsPage.tsx` (870 linhas)
- `apps/desktop/src/LeadsPage.tsx` (1249 linhas)
- `packages/domain/src/entities/{contact.ts, lead.ts}`
- `packages/domain/src/networking/{approachGuard.ts, index.ts}`
- `apps/desktop/src/lib/{store.ts (contactos/leads: 1291-1411, hydrate: 2289-2299), networkingSuggestions.ts, authService.ts (hydrate: 642-719), syncService.ts}`
- `packages/sync/src/{map.ts, sync.ts, gateway.ts, index.ts}`
- `supabase/migrations/{20260107000000_remaining_entities.sql (contacts), 20260902000000_leads.sql, 20260830143654_contact_tier_phase.sql, 20260831000002_contacts_linkedin_ssi.sql, 20260906500000_contacts_priority.sql, 20260907000000_contacts_priority_align_domain.sql}`
- `supabase/tests/database/{rls.test.sql, rls-smoke-remote.sql}`

**Método:** auditoria estática de código (leitura direta + grep direcionado). Ao contrário dos
turnos de Media/Concierge, não se correu a app com sondas — todas as evidências abaixo são de
código, com linha citada relida nesta sessão. O alvo foi auditado contra o padrão das entidades
já maduras (stories, contents, profiles), procurando especificamente as três classes de lacuna
típicas de entidades novas: **mapeamento em falta, persistência que não persiste, identificador
inventado em vez de resolvido**.

## Comportamento esperado (docs, verificado)

- **`novas-features.md:40-46` (§3, CRM):** evolução de agenda para *pipeline de relacionamento* —
  tiers 1/2/3, fases da Parasitagem Ética (`observing → commenting → connect_requested →
  connected → relationship`), alerta automático quando uma relação ativa passa **7 dias sem
  interação**.
- **`implementation_plan.md:30-57` (§2):** ContactsPage elevado a componente de CRM integrado com
  **rota na barra lateral**, indicadores de tier/fase, **badge do `approachGuard`**, alerta de
  inatividade, **botão de registo de interação rápida (Comentário feito, DM enviada, Reunião)**,
  botão "Converter em Lead" **sem perda de histórico**. §2.1 descrevia ainda a LeadsPage como
  **CRM unificado com dois separadores** (Oportunidades / Rede & Contactos).
- **`implementation_plan.md:38`:** "Regra dos 14 dias de comentário (`approachGuard` no
  `@ghost/domain`): **Bloqueio** de convites precipitados a contactos Tier 1/2…". RF-4.2
  (`approachGuard.ts:4-7`) repete: a regra é "**restrição de sistema, não sugestão**".
- **`novas-features.md:48-52` (§4, Analytics):** queixa explícita de que o analytics está
  "mocado" (tokens IA, engajamento, auditoria, rascunho) — a evolução pedida é ingestão real.
- **PLR (`ghost-profile-linkedin-plr-agent-loop-v2.md:20`):** toda a entidade com RLS tem
  "teste positivo e negativo".
- **`issue-tracker.md:392, 408`:** SYNC-02 e CRM-01 dados como **corrigidos**, com
  "verificação pendente Postgres real" no caso do CRM-01.

## Comportamento observado (código, verificado linha-a-linha)

### O que está correto e maduro (verificado, não é lacuna)

1. **Mapeamento camel↔snake completo para as duas entidades.** `map.ts:70-82` cobre os casos
   especiais (`lastDMAt`↔`last_dm_at`, `linkedinSsiRelevance`↔`linkedin_ssi_relevance`) e a regex
   cobre `commentActivityStartedAt`→`comment_activity_started_at`, `lastInteractionAt`→
   `last_interaction_at`, `connectionPhase`→`connection_phase`. O hydrate hand-written
   (`authService.ts:642-665, 689-719`) mapeia **todas** as colunas, incluindo as RF-4.1 e a SSI.
   Não há aqui lacuna de mapeamento — ao contrário do que era de esperar para uma entidade nova.
2. **Persistência cloud-first funcional para ambas.** `store.ts:1323, 1335, 1369, 1391, 1398`
   enfileiram upsert/insert/update/delete; `map.ts:16-17` mapeia ambas as tabelas; outbox tem
   journal em localStorage (`store.ts:615-625, 694-708`), retry com cap e dead-letter
   (`store.ts:649-666`). `syncService.test.ts`, `store.test.ts:333-360/552-618/853-885` e
   `hydration.test.ts:202-287` cobrem o round-trip (incl. `lastDMAt` e `linkedinSsiRelevance`).
3. **Colunas DB todas presentes**, incluindo as adicionadas pelas 4 migrations de evolução, e o
   enum `priority` foi alinhado ao domínio pelo CRM-01 (`20260907000000…sql:21-31`).
4. **`approachGuard` puro, injetável no tempo e bem testado** (5 testes, incluindo o anti-duplicado
   "já conectado"). `networkingSuggestions.ts` é um adaptador fiel do guard.
5. **Analytics real:** `computeContactsAnalytics`/`computeLeadsAnalytics`
   (`packages/analytics/src/analytics.ts:259-275`) contam dados efetivos — nada mocado ali.

### O que falha

6. **A página de Contactos não tem entrada na sidebar** — ver **CRM-02**.
7. **`Lead.lastContactAt` nunca é escrito por nenhuma rota** — ver **CRM-03**.
8. **DM e Reunião não têm botão** (só "Comentei hoje") — ver **CRM-04**.
9. **"Promover a Lead" duplica e não liga** — ver **CRM-05**.
10. **A regra dos 14 dias é contornável no modal de edição** — ver **CRM-06**.
11. **Contacto recém-criado conta como tendo interagido** — ver **CRM-07**.
12. **Scores de afinidade, timeline e benchmark fabricados no LeadsPage** — ver **CRM-08**.
13. **`leads` sem qualquer teste RLS; sem testes de componente das duas páginas** — ver
    **CRM-09 / CRM-10**.

## Lacunas encontradas

| # | Classe | Severidade | Descrição e evidência |
|---|--------|-----------|----------------------|
| **CRM-02** (nova) | Navegabilidade / promessa não entregue | **P1** | `ContactsPage` é **órfã de navegação**: `Sidebar.tsx:72-79` (secção "Rede & Growth") só expõe `leads` e `analytics` — **não existe `key: "contacts"`**. `App.tsx:348-353` renderiza-a só para `page === "contacts"`, estado que nenhum elemento de UI atribui; o único caminho próximo, `ProgressPage.tsx:250`, envia CTAs de *contacts* para `"leads"`. O `implementation_plan.md:48-49` identificou isto ("sem rota na barra lateral") como problema a corrigir e **não foi corrigido**; a unificação CRM com separadores (§2.1) também não foi executada — `LeadsPage` não tem separadores. Consequência: toda a feature RF-4.1/RF-4.2 (tiers, fases, guard, alerta de 7 dias, promote) está **inacessível ao utilizador** exceto via deep state de teste (`App.authEvents.test.tsx:162`). |
| **CRM-03** (nova) | Persistência que não persiste | **P1** | `Lead.lastContactAt` é **campo fantasma**: existe no domínio (`lead.ts:53`), na coluna (`leads.sql:26`), é lido no hydrate (`authService.ts:657`) — mas **nenhuma rota de escrita o define**. `createLead` (`store.ts:1363`) inicializa-o a `null`; `updateLead` (`store.ts:1379-1393`) só toca em `status`/`tier`/`notes`. Grep confirmou: as únicas atribuições no repo ativo são `null` (`store.ts:1363`) e leituras. "Marcar Enviada" (`LeadsPage.tsx:789-797`) e `handleStatusChange`→`contacted` (`LeadsPage.tsx:201-212`) **não** o atualizam. Consequência: qualquer feature de cadência/warm-follow-up que venha a ler este campo lê sempre `null` — exatamente o padrão "persistência que não persiste". |
| **CRM-04** (nova) | Funcionalidade parcial | **P2** | `handleRecordInteraction(contact, type)` aceita `"comment" \| "dm" \| "meeting"` (`ContactsPage.tsx:260`), mas **só existe botão para "comment"** (`:650-658`). O `implementation_plan.md:55` prometia os três ("Comentário feito, DM enviada, Reunião"). Efeito colateral: `Contact.lastDMAt` (`contact.ts:47`) — que só é escrito por `type === "dm"` (`ContactsPage.tsx:266`) — é também **um campo que a UI nunca escreve**. |
| **CRM-05** (nova) | Lógica de negócio / integridade | **P2** | `handlePromoteToLead` (`ContactsPage.tsx:285-312`) não tem **idempotência nem ligação**: cliques repetidos criam leads duplicados (nada verifica se o contacto já foi promovido); `LeadSchema` (`lead.ts:41-56`) **não tem `contactId`**, pelo que a relação não é persistida — o histórico prometido "sem perda" (`implementation_plan.md:56`) é uma concatenação de notas numa string, sem rastro navegável. |
| **CRM-06** (nova) | Conformidade com spec (RF-4.2) | **P2** | O `approachGuard` é **só sugestão na UI**. O select de "Fase da Parasitagem" no modal de edição (`ContactsPage.tsx:786-798`) permite mudar `connectionPhase` para `connect_requested`/`connected`/`relationship` a qualquer momento, **contornando a regra dos 14 dias** que RF-4.2 classifica de "restrição de sistema". Não existe nenhum botão "Pedir Conexão" que valide via `canRequestConnection`; o guard só alimenta a "Diretriz" (`:638-645`). Nota adicional: **nenhum campo regista *quando* o convite foi pedido** (falta `connectRequestedAt` na entidade/DB). |
| **CRM-07** (nova) | Lógica de negócio | **P2** | Na criação, `lastInteractionAt: editingContact?.lastInteractionAt ?? new Date().toISOString()` (`ContactsPage.tsx:220`) — **criar um contacto conta como interação**. Consequências: (a) o alerta de 7 dias (`:329-339`) conta desde a criação de um contacto que nunca foi abordado; (b) o badge mostra "0d sem interação" — a `else`-branch do alerta (`isInactive = connectionPhase !== "observing"`, `:337-338`) já trata corretamente o caso `null`, logo a inicialização a `now` é desnecessária e incorreta. |
| **CRM-08** (nova) | Comunicação / dados à frente da realidade | **P2** | `LeadsPage` apresenta dados que não existem: (a) **"Índice de Afinidade / 100"** é um lookup estático por tier — 92/78/55 (`LeadsPage.tsx:84-88`, render `:729-737`); (b) a timeline do drawer tem evento **hardcoded** "Reagiu e visualizou publicação sobre autonomia de equipas" (`:811-829`) — não há nenhuma fonte de dados de interações; (c) o card "Leads de Alta Afinidade (Tier 1)" descreve-os como "Executivos **com interações recorrentes nos últimos 14 dias**" (`:413`) mas é `leads.filter(l => l.tier === 1).length` (`:158`); (d) "Benchmark nicho B2B: 18%" (`:434`) é inventado. É a mesma classe do MEDIA-06 e contradiz diretamente `novas-features.md:48-52` (analytics mocado como dívida conhecida). |
| **CRM-09** (nova) | Testes / RLS | **P2** | A tabela `leads` **não tem qualquer teste RLS**: `rls.test.sql` tem 16 referências a `contacts` (testes 9/10 de isolamento + teste 24 das colunas RF-4.1) e **zero** a `public.leads` (grep `public\.leads|into leads|from leads` vazio); `rls-smoke-remote.sql` também não cobre. As 4 policies (`leads.sql:36-49`) estão definidas mas **nunca verificadas** — padrão idêntico ao MEDIA-07 (media_items). Viola a invariante PLR "teste positivo e negativo". |
| **CRM-10** (nova) | Testes | **P2** | **Não existe `ContactsPage.test.tsx` nem `LeadsPage.test.tsx`** (glob confirmou). O `implementation_plan.md:77` prometia "testes dedicados para a integração de Contactos no CRM". Toda a lógica de UI — filtros, cálculo de inatividade, `handlePromoteToLead`, `handleRecordInteraction`, respeição do guard no modal — fica **sem cobertura**. (Para comparação, `networkingSuggestions` e `approachGuard`, as peças de domínio, estão bem testados.) |
| **CRM-11** (nova) | Copy / lógica | **P3** | Em `networkingSuggestions.ts:67-78`, quando o guard permite, a ação diz sempre "Pode enviar convite de conexão (**mínimo de 14 dias de comentário cumprido**)". Para um **Tier 3** — que pelo próprio guard dispensa comentários (`approachGuard.ts:42-45`) — a frase é **falsa**: o utilizador vê "14 dias cumpridos" sobre um contacto sem atividade nenhuma registada. |
| **CRM-12** (nova) | Validação | **P3** | `ContactSchema`/`LeadSchema` (zod, com `.url()`/`.email()`) **nunca são parsed na app** (grep a `ContactSchema.parse|safeParse` = vazio). `ContactsPage.tsx:762` (email) e `:753` (LinkedIn) são `input` sem `type`, e a DB só valida *length* (`contacts.sql:55-56`). Resultado: "aaa" é aceite como email e guardado; a promessa de validação do domínio fica morta. |
| **CRM-13** (nova) | Consistência de arquitetura | **P3** | Geração de identificador no sítio errado: o **contacto** gera o id no **componente** (`ContactsPage.tsx:205`, `crypto.randomUUID()`), enquanto o **lead** gera na **store** (`store.ts:1352`). Ambos são UUIDs client-side — o padrão correto para entidades client-owned com `onConflict: "id"` — mas a geração devia estar centralizada na store, como já faz o lead e as restantes entidades. |
| **CRM-14** (nova) | Coerência de docs de domínio | **P3** | `contact.ts:11-13` comenta "1 = novo/descoberto, 2 = ativo, 3 = prioridade máxima (relação forte)", mas a UI apresenta **Tier 1 = Elite C-Level** e **Tier 3 = Suporte/Comunidade** (`ContactsPage.tsx:44-66`), e o `approachGuard.ts:42` trata o **tier 3 como relação forte** (bypass da regra). UI e guard são coerentes entre si; o comentário do domínio é o errado — é exatamente o tipo de documento que levará a próxima pessoa a "corrigir" o guard no sentido inverso. |
| **CRM-15** (nova, transversal) | Persistência vs visibilidade | **P2** | **Janela pós-F5 em que escritas locais persistidas não aparecem na UI.** No boot, `hydrateFromCloud` (`App.tsx:88-97`) corre **antes** do flush do outbox (carregado do journal em `store.ts:547`); `startAutoSync` (`syncService.ts:155-194`, `App.tsx:227-233`) **só faz push** — não há pull periódico nem re-hydrate após `runSync`. Logo: um contacto criado offline, corretamente persistido no journal e com sync bem-sucedido, **não aparece na lista até ao próximo evento de auth** (login / troca de workspace). Não é perda de dado (a cloud fica certa); é invisibilidade transitória. Afeta todas as entidades; contacts/leads são as mais recentes e as que o utilizador menos espera "perder". |

## Propostas de correção (detalhadas para implementação por outra pessoa)

### CRM-02 — Dar rota à ContactsPage (P1; depende de uma decisão — ver §Ambiguidades)

**Opção A (rápida, rota própria):** em `apps/desktop/src/components/Sidebar.tsx`, secção
"Rede & Growth" (`:75-78`), adicionar antes de `leads`:

```tsx
{ key: "contacts", label: "Contactos & Rede", icon: Users, statusDot: "primary" },
```

E em `ProgressPage.tsx:250` distinguir: `ctaHref.includes("contacts") → setPage("contacts")`
(hoje manda ambos para `"leads"`). Verificar `Page` em `appState.ts:6` — já inclui `"contacts"`.

**Opção B (o que o plano descrevia, CRM unificado):** mover a gestão de contactos para dentro de
`LeadsPage` com dois separadores (Oportunidades / Rede & Contactos) sincronizados com o estado
global `page` (`"leads"` → separador Oportunidades; `"contacts"` → separador Contactos), mantendo
`ContactsPage` como componente filho. Nesse caso a sidebar continua com uma só entrada e o
`App.tsx:348-354` deixa de precisar do ramo autónomo.

**Recomendação do Analista:** a Opção A resolve a P1 num diff pequeno e sem risco; a Opção B é
um trabalho de produto maior e pode ficar para depois. Se for só A, adicionar também um
`data-testid="nav-contacts"` e um teste (`CRM-10`) que navegue e veja a lista.

### CRM-03 — Fazer `lastContactAt` existir de verdade (P1)

1. `apps/desktop/src/lib/store.ts`, `updateLead` (`:1379-1393`): aceitar `lastContactAt` no
   `patch` **e** derivá-lo — quando `patch.status === "contacted"` e `patch.lastContactAt` for
   undefined, setar `new Date().toISOString()`. (Sozinho cobre "Marcar Enviada" e qualquer
   avanço manual para `contacted`.)
2. `LeadsPage.tsx:789-797` ("Marcar Enviada") e `handleStatusChange`: nenhuma mudança extra
   necessária se a derivação acima for feita; mas vale a pena **mostrar** o valor no drawer —
   substituir o evento hardcoded da timeline (`:811-829`) por "Última abordagem:
   `{formatDate(updated.lastContactAt)}`" quando existir (ataca também o CRM-08).
3. Estender o teste `store.test.ts:214` ("move lead para contacted") para assertar
   `lastContactAt !== null`.

### CRM-04 — Botões de DM e Reunião (P2)

Em `ContactsPage.tsx`, junto a "Comentei hoje" (`:650-658`), adicionar dois botões com ícones
`Send` (já importado) e `Calendar` (já importado, atualmente **não usado** — import morto):

```tsx
<button onClick={() => void handleRecordInteraction(c, "dm")} title="Registar DM enviada hoje">
  <Send /> Enviei DM
</button>
<button onClick={() => void handleRecordInteraction(c, "meeting")} title="Registar reunião">
  <Calendar /> Reunião
</button>
```

A lógica de `handleRecordInteraction` já trata ambos corretamente (`lastDMAt` em `:266`,
`commentActivityStartedAt`/fase em `:267-275`). Decidir com o Supervisor se "Reunião" deve
também criar `calendar_entry` (hoje não cria) — ver §Ambiguidades.

### CRM-05 — Promover sem duplicar e com ligação (P2)

1. **Domínio:** adicionar `contactId: z.string().uuid().nullable().default(null)` a `LeadSchema`
   (`lead.ts`, antes de `lastContactAt`).
2. **DB:** nova migration `…_leads_contact_id.sql`: `alter table public.leads add column
   contact_id uuid references public.contacts(id) on delete set null;` + `create unique index
   leads_contact_id_idx on public.leads (workspace_id, contact_id) where contact_id is not null;`
   (único por workspace, e só quando promovido — leads manuais continuam sem contacto).
3. **Store:** `createLead` aceitar `contactId?`; antes de criar, procurar lead existente com esse
   `contactId` no workspace — se existir, devolvê-lo em vez de duplicar (upsert semântica).
4. **UI:** `handlePromoteToLead` passar `contactId: contact.id`; mostrar badge "Já no pipeline"
   no card do contacto quando a liderança exista (precisa de um `listLeads` filtrado por
   contactId na store, ou de um join ao carregar — manter simples: a ContactsPage pode verificar
   ao promover e fazer toast de informação em vez de criar).
5. **Hydrate/sync:** `contactId`→`contact_id` já funciona pela regex de `camelToSnake` (testar);
   adicionar ao mapper hand-written do hydrate em `authService.ts:645-660`.

### CRM-06 — Fazer RF-4.2 ser uma restrição (P2)

**Mínimo viável:** no modal de edição (`ContactsPage.tsx:786-798`), quando o utilizador escolhe
`connect_requested`, validar no `handleSaveContact` com `canRequestConnection` (importado de
`@ghost/domain`, como já importa `APPROACH_MIN_COMMENT_DAYS`):

```ts
if (formPhase === "connect_requested" && editingContact) {
  const decision = canRequestConnection({ contact: { tier: formTier, connectionPhase: editingContact.connectionPhase, commentActivityStartedAt: editingContact.commentActivityStartedAt } });
  if (!decision.allowed) {
    toast.warning(`Não é possível pedir conexão ainda: ${decision.reason}.`);
    return; // ou reverter o select
  }
}
```

**Mais correto (recomendado):** remover `connect_requested` do select do modal (uma fase de
convite só se atinge por ação) e adicionar um botão **"Pedir Conexão"** no card, visível só nas
fases `observing`/`commenting`, que chama o guard e — se permitido — grava
`connectionPhase: "connect_requested"` via `handleRecordInteraction`-like flow. Isso exige
adicionar `connectRequestedAt` à entidade/DB para registar *quando* (hoje não existe) — ver
§Ambiguidades.

### CRM-07 — Não contar criação como interação (P2)

Em `ContactsPage.tsx:220`:

```ts
lastInteractionAt: editingContact ? editingContact.lastInteractionAt : null,
```

A `else`-branch do alerta (`:336-338`, `isInactive = connectionPhase !== "observing"`) já cobre o
`null`. Teste: contacto criado em `observing` sem interações → sem badge; criado já em
`commenting` → badge "Sem interação recente" (correto: declarou parasitagem sem nunca registar).

### CRM-08 — Acabar com os dados fabricados do LeadsPage (P2)

- **"Índice de Afinidade"** (`:84-88`, `:729-737`): ou remover o número, ou rotular honestamente —
  e.g. "Tier {t} · potencial de afinidade (heurística offline)" — seguindo o exemplo do
  `networkingSuggestions.ts` que já marca `source: "offline"`. Idealmente, alimentar de dados
  reais quando existirem (engajamento + `lastContactAt` pós-CRM-03).
- **Timeline** (`:811-829`): apagar o evento hardcoded "Reagiu e visualizou publicação sobre
  autonomia de equipas"; manter só "Criado em … via {source}" (que é real) e, após CRM-03, a
  linha de última abordagem. O título "Histórico & Dwell Time — Últimos 30 dias" (`:808`) também
  promete dados que não existem: mudar para "Histórico" ou remover.
- **Card Tier 1** (`:398-416`): a descrição "Executivos com interações recorrentes nos últimos 14
  dias" (`:413`) não corresponde a `leads.filter(tier===1).length` — reescrever para "Leads de
  maior potencial (Tier 1)".
- **"Benchmark nicho B2B: 18%"** (`:434`): remover ou marcar como meta externa não validada.

### CRM-09 — Testes RLS para `leads` (P2)

Em `supabase/tests/database/rls.test.sql`, replicar a estrutura dos testes 9/10 de `contacts`
(`:162-180`) para `leads`: setup com dois workspaces e utilizadores distintos; asserts de que
select/insert/update/delete cross-workspace **falham** e within-workspace **passam**. Cobre
também o `on delete cascade` da FK a `workspaces`.

### CRM-10 — Testes de componente (P2)

Criar `apps/desktop/src/ContactsPage.test.tsx` (mock da store, no padrão dos outros `.test.tsx`
da app) com, no mínimo:

1. criar contacto via modal → aparece na lista + `store.upsertContact` chamado com
   `lastInteractionAt: null` (cobre CRM-07);
2. filtros (tier/fase/só inativos) reduzem a lista corretamente;
3. contacto Tier 2 com `lastInteractionAt` há 8 dias → badge de inatividade presente; há 3 dias →
   ausente;
4. "Comentei hoje" → `upsertContact` recebe `commentActivityStartedAt` preenchido e fase
   `observing → commenting`;
5. "Promover a Lead" → `createLead` chamado uma vez por clique repetido (cobre CRM-05 quando
   implementado);
6. modal de edição com fase `connect_requested` num contacto sem atividade → **bloqueado** (cobre
   CRM-06 quando implementado).

E `LeadsPage.test.tsx`: criação de lead, avanço de estágio, `handleStatusChange → contacted`
deixa `lastContactAt` preenchido (cobre CRM-03).

### CRM-11 — Copy do Tier 3 (P3)

Em `networkingSuggestions.ts:67-78`, quando `decision.allowed` for `true` **e** `tier === 3`,
devolver ação própria: "Relação quente — podes pedir conexão agora (Tier 3 dispensa o ciclo de
comentários)." Manter a frase atual só para Tier 1/2.

### CRM-12 — Validar no cliente (P3)

Na store (`upsertContact`/`createLead`), validar com `ContactSchema.safeParse`/`LeadSchema.safeParse`
antes de escrever, devolvendo erro utilizável (a UI já tem `mensagemDeErro`). Alternativa mais
barata: em `ContactsPage.tsx`, `type="email"` no input de email (`:762`) e `type="url"` no de
LinkedIn (`:753`) + feedback a vermelho. A primeira é melhor porque cobre todos os callers.

### CRM-13 — Centralizar geração de id (P3)

Em `store.ts:upsertContact` (`:1308`): `id: contact.id ?? crypto.randomUUID()`; em
`ContactsPage.tsx:205` deixar de gerar (`id: editingContact?.id`). Atualizar o tipo do input na
interface (`store.ts:163-180`) para `id?`.

### CRM-14 — Corrigir a doc de tiers (P3)

Reescrever o comentário de `contact.ts:10-13` para a semântica real e coerente UI+guard:

```
 * 1 = Elite (alvos estratégicos C-Level; exige 14 dias de comentário prévio),
 * 2 = Nicho (pares/influenciadores; exige 14 dias),
 * 3 = Suporte/relação quente (comunidade que já amplifica; dispensa o ciclo).
```

### CRM-15 — Fechar a janela de invisibilidade pós-F5 (P2, transversal)

Duas opções (ver §Ambiguidades):

- **(a) Pull-after-push:** em `syncService.ts`, depois de `runOnce` com `result.sent > 0`, chamar
  `hydrateFromCloud(workspaceId, store)` — exige passar o workspace/ouvir no nível do App.
- **(b) Replay local:** depois de cada `hydrateFromCloud` (ou no fim do boot), aplicar ao Map os
  payloads das operações pendentes do outbox (`upsert`/`insert`/`update` por id, ignorando
  `delete`) — não depende da cloud e cobre também o modo demo.

**Recomendação do Analista:** (b) é mais robusta (cobre demo/offline) e localiza-se na store;
( a ) é mais simples mas repete tráfego. Em qualquer caso, o contato/lead em falta é o sintoma
mais visível para o utilizador.

## Verificações que recomendo ao Supervisor (não fechadas por mim)

- **CRM-01 "verificação pendente Postgres real"** (`issue-tracker.md:408`): o **push de
  contactos nunca foi validado contra Supabase real** (o `rls-smoke-remote.sql` não menciona
  `contacts` nem `leads`). Antes de declarar a sync de contactos fechada, correr um smoke que
  faça upsert de um contacto com **todos** os campos RF-4.1 + SSI e confirmar a linha.
- **Decisão de privacidade pendente** (`20260907000000…sql:34-36`): a migration de alinhamento
  do `priority` deixa explícito que a **cifra client-side dos dados de CRM (sensíveis) ficou por
  decidir**. Hoje emails/notas de contactos viajam em texto-livre sob RLS por workspace — qualquer
  **membro** do workspace lê o CRM dos outros. Ameaça real (`threat-model.md`) ou aceitável?
- Sugiro também confirmar se `contacts.tier` precisa do `check (tier between 1 and 3)` que
  `leads` já tem (`leads.sql:22`) — hoje aceitaria qualquer inteiro.

## Ambiguidades de spec (perguntas em aberto)

1. **CRM-02:** a intenção de produto é a ContactsPage como **rota própria** (Opção A) ou como
   **separador dentro da LeadsPage** (Opção B, o que o `implementation_plan.md` descrevia)?
2. **CRM-04:** a interação "Reunião" deve criar `calendar_entry` ou é só um carimbo de data?
3. **CRM-06:** o guard deve **bloquear duro** a mudança de fase ou só avisar? E adiciona-se
   `connectRequestedAt` à entidade + coluna (parece necessário para qualquer relatório de
   cadência)?
4. **CRM-08:** os "scores de afinidade" vão ser alimentados por dados reais
   (`post_engagements`/`lastContactAt`) ou mantêm-se como heurística rotulada?
5. **CRM-15:** preferem pull-after-push (a) ou replay local do outbox pós-hydrate (b)?

---

*Documento de trabalho — Analista, sessão 2026-09-20. Auditoria estática; sem sondas de runtime.*
