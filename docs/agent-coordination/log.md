# Log de Coordenação — Analista / Avaliador / Supervisor

## 2026-09-20 — Analista: início de sessão

A iniciar auditoria profunda no seguinte alvo (definido pelo utilizador):

- `apps/desktop/src/ContactsPage.tsx`
- `apps/desktop/src/LeadsPage.tsx`
- `packages/domain/src/**` — ficheiros de contacts/networking
- `packages/sync/src/**`

Enquadramento: `implementation_plan.md` descreve a integração recente de Contactos no CRM
(tiers, fases de Parasitagem Ética, `approachGuard` de 14 dias, alerta de inatividade de 7 dias,
ponte Contacto → Lead). O foco da auditoria é detetar lacunas do tipo que outras entidades já
resolvem: mapeamento em falta, persistência que não persiste, identificador inventado em vez de
resolvido.

Modo de sessão: análise apenas (não edito código de aplicação). Produzo relatório com propostas
de correção detalhadas para o Supervisor aplicar.

---

## 2026-09-20 — Analista: fim de sessão (relatório de auditoria)

**Relatório completo:** `docs/auditoria-2026-09-20-modulo-crm-contacts-leads.md`
(resumo abaixo; lá estão as propostas de correção implementáveis por outra pessoa).

### O que investiguei

Auditoria estática (leitura de código + grep, sem sondas de runtime) da stack completa de
Contactos e Leads: UI (`ContactsPage.tsx`, `LeadsPage.tsx`, `Sidebar.tsx`, `App.tsx`), domínio
(`entities/contact.ts`, `entities/lead.ts`, `networking/approachGuard.ts`,
`networkingSuggestions.ts`), persistência (`store.ts`, `authService.ts` hydrate,
`syncService.ts`) e sync (`packages/sync/src/*`), mais as 6 migrations de DB e os testes
pgTAP/Vitest. Comparei propositadamente com entidades já maduras (stories, contents, profiles)
para apanhar as três classes típicas: mapeamento em falta, persistência que não persiste,
identificador inventado.

### O que encontrei (14 lacunas: 2× P1, 7× P2, 5× P3)

- **P1 — CRM-02:** `ContactsPage` é **órfã de navegação** — a sidebar (`Sidebar.tsx:72-79`) não
  tem `key: "contacts"`; `ProgressPage.tsx:250` manda CTAs de contactos para "leads". Toda a
  feature RF-4.1/RF-4.2 está inacessível. O `implementation_plan.md:48` já a apontava e não foi
  corrigida.
- **P1 — CRM-03:** `Lead.lastContactAt` é **campo fantasma** — existe no domínio, na coluna DB e
  no hydrate, mas **nenhuma rota o escreve** (grep confirmou; `updateLead` não o toca; "Marcar
  Enviada" não o seta). Padrão clássico "persistência que não persiste".
- **P2 — CRM-04:** botões DM/Reunião em falta — `handleRecordInteraction` aceita os 3 tipos mas
  só "comment" tem botão. Como efeito, `lastDMAt` também nunca é escrito pela UI.
- **P2 — CRM-05:** "Promover a Lead" sem idempotência nem ligação (sem `contactId` no Lead;
  cliques repetidos duplicam; histórico não é navegável).
- **P2 — CRM-06:** o `approachGuard` é **só sugestão** — o select de fase do modal de edição
  permite `connect_requested` a qualquer momento, contornando a regra dos 14 dias que RF-4.2
  classifica de "restrição de sistema".
- **P2 — CRM-07:** criar contacto conta como interação (`lastInteractionAt = now`), o que atrasa
  o alerta de inatividade em 7 dias e mostra "0d" sobre quem nunca foi abordado.
- **P2 — CRM-08:** LeadsPage apresenta dados fabricados — "Índice de Afinidade" é lookup
  estático (92/78/55), a timeline do drawer tem evento hardcoded, o card Tier 1 descreve
  "interações recorrentes nos últimos 14 dias" e há um "benchmark 18%" inventado. Mesma classe
  do MEDIA-06; contradiz `novas-features.md:48-52`.
- **P2 — CRM-09:** `leads` **não tem nenhum teste RLS** (pgTAP cobre `contacts`, zero a leads;
  o smoke remoto também não). Padrão idêntico ao MEDIA-07.
- **P2 — CRM-10:** **não existem** `ContactsPage.test.tsx`/`LeadsPage.test.tsx` (o plano
  prometia testes dedicados).
- **P2 — CRM-15 (transversal):** janela pós-F5 em que escritas locais persistidas (journal +
  sync bem-sucedido) **não aparecem na UI** — no boot o hydrate corre antes do flush e não há
  pull-after-push nem replay do outbox.
- **P3 — CRM-11** (copy do Tier 3 diz "14 dias cumpridos" sobre um contacto sem atividade),
  **CRM-12** (schemas zod nunca são parsed na app; email/URL inválidos aceites), **CRM-13** (id
  do contacto gerado no componente em vez da store), **CRM-14** (doc de tiers do domínio
  contradiz UI e guard).

### Verificado e **bom** (não é lacuna — evitar retrabalho)

- Mapeamento camel↔snake **completo** para contact e lead (casos especiais + regex), em ambos os
  sentidos; o hydrate hand-written cobre todas as colunas RF-4.1 + SSI.
- Colunas DB todas presentes; enums alinhados pelo CRM-01.
- Outbox com journal, retry com cap e dead-letter funciona para ambas as entidades; round-trip
  testado no syncService/store/hydration.
- `approachGuard` puro, injetável no tempo, com 5 testes (incl. anti-duplicado).
- `computeContactsAnalytics`/`computeLeadsAnalytics` lêem dados reais.

### Perguntas em aberto

1. **Para o Supervisor (CRM-02):** ContactsPage como rota própria na sidebar (rápido) ou como
   separador dentro da LeadsPage (o que o plano descrevia)? A escolha define a correção.
2. **Para o Supervisor (CRM-06):** o guard **bloqueia duro** ou só avisa? Adicionamos
   `connectRequestedAt` (parece necessário para relatórios de cadência)?
3. **Para o Supervisor (CRM-15):** pull-after-push ou replay local do outbox pós-hydrate?
4. **Para o Avaliador:** o push de contactos nunca foi smoke-testado contra Postgres real
   (CRM-01 estava "verificação pendente") — recomendar um smoke com todos os campos RF-4.1.
5. **Para o Avaliador/Supervisor (privacidade):** a migration do CRM-01 deixa explícito que a
   **cifra de dados de CRM (sensíveis) ficou por decidir** — hoje emails/notas viajam em
   texto-livre sob RLS de workspace, ou seja, **membros do workspace leem o CRM uns dos outros**.
   É ameaça real ou aceitável?

### Notas de processo

- O enunciado trazia o placeholder `[ALVO — …]` por preencher; confirmei o alvo por pergunta
  antes de começar.
- A política de ficheiros começou read-only; a criação deste log foi negada e eu escalei uma vez
  com justificação, momento em que a política passou a workspace-write. Não editei **nenhum
  ficheiro de código** — só documentação (este log + o relatório).

---

## 2026-09-20 — Avaliador: veredicto independente (escrito ANTES de ler a entrada do Analista)

Metodologia: auditoria independente por leitura de código dos quatro alvos + camadas adjacentes
necessárias para fechar o ciclo (`store.ts` write-path de contact/lead, `authService.ts`
hydrate, `syncService.ts`, migrations de DB, testes pgTAP/Vitest). **Corri os testes existentes
sem escrever nenhum novo.** Não editei nenhum ficheiro de código; a única escrita foi esta entrada.

### Comandos executados e resultados exatos

| Comando | Resultado |
|---|---|
| `pnpm --filter @ghost/domain run test` | 14 ficheiros, **165/165 passam** (incl. `networking/approachGuard.test.ts`, 5 testes) |
| `pnpm --filter @ghost/sync run test` | 2 ficheiros, **16/16 passam** (`test/sync.test.ts` 13, `gateway-client-reuse.test.ts` 3) |
| `pnpm --filter @ghost/desktop run test` | 34 ficheiros, **296 passam / 1 falha**: `storeWorkspaceSync.test.ts` — "Could not find the function public.invite_workspace_member(p_email, p_role, p_workspace_id) in the schema cache". Falha prévia, alheia aos alvos (depende de schema cache vivo; é o teste OUTBOX-02 de convites) |
| `pnpm --filter @ghost/domain run typecheck` (+ `@ghost/sync`, `@ghost/desktop`) | **Limpo**, 0 erros |
| `pnpm run lint` | **7 erros** (5 em `store.test.ts:1022-1136`, 2 em `store.ts:1720` — fora dos alvos) + **67 warnings**, dos quais 5 em `ContactsPage.tsx` e 5 em `LeadsPage.tsx` (detalhados abaixo) |

Nota de execução: o `vitest` precisa do serviço esbuild interno (processo filho com stdio em
pipe), o que a sandbox confinada nega com `spawn EPERM`; escalonei uma vez com justificação para
arrancar as suites, e a política entretanto passou a acesso total.

### Verifiquei como CORRECTO e FUNCIONAL (baseline positivo)

- **Mapeamento camel↔snake completo e correto** para `contact` e `lead`, verificado campo-a-campo
  contra as DDLs reais: `20260107000000_remaining_entities.sql:49-62` (contacts base),
  `20260830143654_contact_tier_phase.sql`, `20260831000002_contacts_linkedin_ssi.sql`,
  `20260906500000_contacts_priority.sql` + `20260907000000_contacts_priority_align_domain.sql`
  (enums de priority alinhados ao domínio), `20260902000000_leads.sql`. Os casos especiais de
  `camelToSnake`/`snakeToCamel` (`lastDMAt`, `linkedinSsiRelevance`, `repliedWithin90min`) são
  indispensáveis — sem eles o regex genérico produziria `last_d_m_at`. Testados em `sync.test.ts`.
- **SyncEngine idempotente** para contact/lead: o `id` é estável entre create e edit, e o
  `onConflict: "id"` (`sync.ts:85-87`) é o correto para ambas as entidades; `delete` vai por
  `entityId`; retry com cap e dead-letter no outbox (`store.ts:636-668`) funciona; round-trip
  coberto por `syncService.test.ts`, `store.test.ts`, `hydration.test.ts`.
- **`approachGuard.canRequestConnection`** é puro, injeta `now` para testes, e a regra
  anti-duplicado ("já conectado") está correta e testada.
- **Hydration hand-written** (`authService.ts:642-665` leads, `689-719` contacts) cobre todas as
  colunas RF-4.1 + SSI. (É uma segunda fonte de verdade relativamente ao `fromDbRow`, mas está
  completa e bate com as colunas.)
- **Typecheck limpo** nos três pacotes.

### Achados próprios (cada um com ficheiro/linha)

**LEADS-01 — "Copiar Gancho" copia a mensagem do lead errado (funcional, P2).**
`LeadsPage.tsx:572, 605, 637, 669` passam a todos os `LeadCard` `onCopy={() => copyToClipboard(suggestedMessage, ...)}`, em que `suggestedMessage` (linhas 295-301) deriva **only de `selectedLead`**. O botão faz `e.stopPropagation()` (linha 1224-1227), pelo que **não seleciona o card primeiro**. Clicar em "Copiar Gancho" num card que não seja o selecionado põe na área de transferência a mensagem do lead que está no drawer, não a do card. Só o botão do drawer (linha 782) está correto.

**LEADS-02 — dados fabricados no drawer (integridade, P2).** Timeline hardcoded idêntica para
todos os leads — "Reagiu e visualizou publicação sobre autonomia de equipas." (linhas 811-829),
apresentada como "Histórico & Dwell Time — Últimos 30 dias"; "Índice de Afinidade" é um lookup
estático por tier (`TIER_AFFINITY` 92/78/55, linhas 84-88) apresentado como medição.

**CONTACTS-01 — inversão de tier no promote (semântica, P2).** `ContactsPage.tsx:296` copia
`tier: contact.tier` direto para o lead. O domínio comenta tier 3 = "prioridade máxima (relação
forte)" (`contact.ts:11-13`) e o guard trata tier 3 como bypass dos 14 dias
(`approachGuard.ts:42-45`); o lead define tier 1 = "alto potencial", 3 = "a monitorizar"
(`lead.ts:18-20`), e a UI mostra Tier 1 = Elite / Tier 3 = Suporte (`ContactsPage.tsx:44-66`).
Promover o contacto de relação mais forte produz o lead de **menor** afinidade. (O comentário do
domínio é o discrepante — ver DOMAIN-02 — mas a cópia cega do valor é um defeito à parte.)

**CONTACTS-02 — validação de email/URL inexistente (P2).** `handleSaveContact` (linhas 192-239)
só valida `formName.trim()`; `email` e `linkedinUrl` seguem sem qualquer validação de formato.
Grep a `ContactSchema.parse`/`LeadSchema.parse` em código de aplicação: **zero** (só em testes e
em `attic/local-store/src/repositories.ts:671`). A DDL só tem CHECKs de comprimento — dados
malformados chegam à cloud e ficam.

**COBERTURA-01 — zero testes de componente para os dois alvos (P2).** Não existe
`ContactsPage.test.tsx` nem `LeadsPage.test.tsx`; a lógica de contactos/leads só é testada via
`store.test.ts` (61 testes) e `networkingSuggestions.test.ts` (5). `ContactsPage` é apenas
montada incidentalmente por `App.authEvents.test.tsx` (com warnings de `act()`).

**DOMAIN-01 — NaN no approachGuard autoriza conexão (P3).** `approachGuard.ts:54-57`: se
`commentActivityStartedAt` for um timestamp inválido, `new Date()` → `NaN` → `days` = `NaN` →
`NaN < 14` é **false** → devolve `allowed: true`. Como o schema nunca é parsed na write path
(CONTACTS-02), um valor corrompido autoriza silenciosamente o convite.

**CONTACTS-03 — promote sem dedup (P3).** `handlePromoteToLead` (linha 288): `const created` é
declarado e nunca usado (warning do lint confirma); cliques repetidos duplicam leads.

**CONTACTS-04 — constante morta (P3).** `sevenDaysMs` (linha 317) é calculada e nunca usada; o
limiar real é `daysSinceInteraction >= 7` (linha 335) — magic number duplicado na mesma função.

**CONTACTS-05 — relógio dos 14 dias não é limpo (P3).** Ao editar e tirar a fase de "commenting"
(linhas 217-219), `commentActivityStartedAt` retém a data antiga; ao regressar a "commenting" o
contador não reinicia.

**DOMAIN-02 — doc de domínio contraditória (P3).** `contact.ts:11-13` vs UI e guard (base do
CONTACTS-01).

**LEADS-03/04/05 (P3):** `loading` declarado e nunca lido (linha 104) — não há estado de
carregamento, as colunas kanban renderizam vazias entretanto; `handleRemoveLead` (linhas 237-249)
usa o closure staled e `leads` para escolher o próximo selecionado (funciona, mas é frágil);
`copyToClipboard` (linhas 251-255) sem `.catch` — falha silenciosa sem feedback onde não há
Clipboard API.

### Veredicto

O módulo CRM (contactos + leads) está **estruturalmente são no que toca a sync**: mapeamento,
idempotência, retry e hidratação estão corretos e testados, e o approachGuard é puro. Os
problemas estão na **camada de UI e na ponte Contacto→Lead**: um bug funcional que copia dados do
lead errado (LEADS-01), uma inversão semântica de tier no promote (CONTACTS-01), validação
inexistente (CONTACTS-02) e apresentação de dados fabricados como medição (LEADS-02). A par com
isto, cobertura de testes das duas páginas é nula. Nada disto afeta a integridade do sync
cloud→front, mas afeta a confiança no que a UI mostra.

---

## 2026-09-20 — Avaliador: comparação depois de ler o Analista

Li a entrada do Analista **depois** de o veredicto acima estar formado. (Transparência: enquanto
procurava a definição de tiers nos docs, um `grep` a `RF-4.1` devolveu incidentalmente 3 linhas
deste log — linhas 43, 76, 91 — antes de eu o ler na íntegra. Não alterou a análise acima: todos
os achados próprios estão suportados em código que li diretamente, e re-verifiquei as alegações
dele por mim mesmo antes de as endossar.)

### Concordamos (encontrei o mesmo de forma independente)

- Zod nunca parsed na app; email/URL inválidos aceites — o meu **CONTACTS-02** = o seu **CRM-12**.
- Doc de tiers do domínio contradiz UI e guard — meu **DOMAIN-02** = seu **CRM-14**.
- LeadsPage apresenta dados fabricados — meu **LEADS-02** = seu **CRM-08** (ele detalhou mais:
  o "benchmark 18%" e a copy do card Tier 1, que eu não citei).
- Zero testes dedicados às páginas — meu **COBERTURA-01** = seu **CRM-10**.
- Promote a Lead sem idempotência — meu **CONTACTS-03** ⊂ seu **CRM-05** (ele vai mais longe e
  acerta: falta um `contactId` no Lead, sem o qual duplicatas são indistinguíveis).
- **Baseline positivo idêntico**: mapeamento completo nos dois sentidos, hydrate cobre todas as
  colunas RF-4.1 + SSI, enums alinhados, outbox com journal/retry/dead-letter funcional, guard
  puro e testado. Confirmei tudo isto por execução.

### Ele encontrou o que eu não vi (re-verifiquei — confirmo)

- **CRM-02 (P1), ContactsPage órfã de navegação.** Confirmei: `Sidebar.tsx:51-77` não tem
  `key: "contacts"` (só "leads"); `App.tsx:348` só renderiza a página para `page === "contacts"`,
  estado que **nenhum** elemento de UI atribui. Toda a feature RF-4.1/RF-4.2 está inacessível.
  Foi a minha maior omissão — analisei a página em detalhe e nunca verifiquei se era alcançável.
- **CRM-03 (P1), `Lead.lastContactAt` é campo fantasma.** Confirmei por grep: só aparece em
  `authService.ts:657` (leitura no hydrate) e `store.ts:1363` (createLead = `null`). Nenhuma rota
  escreve um valor real; `updateLead` (store.ts:1379-1393) nem o aceita no patch; "Marcar
  Enviada" (`handleStatusChange` → `contacted`, LeadsPage.tsx:791) não o define.
- **CRM-09**, leads sem nenhum teste RLS. Confirmei: `rls.test.sql` tem 16 referências a
  `contacts`, **zero** a `leads`.
- **CRM-04**, `handleRecordInteraction` aceita `"comment" | "dm" | "meeting"` (linha 260) mas só
  "comment" tem botão (linha 652) — vi a assinatura e não sinalizei. Como efeito, `lastDMAt`
  também nunca é escrito pela UI.
- **CRM-06**, o select de fase do modal (`ContactsPage.tsx:786-798`) permite
  `connect_requested` a qualquer momento, contornando a regra dos 14 dias. Vi o select mas não o
  liguei à promessa do guard.
- **CRM-07**, criar contacto conta como interação (`lastInteractionAt = now`, linha 220),
  atrasando o alerta de inatividade. Vi a linha e subvalorizei-a.
- **CRM-15**, janela pós-F5 em que escritas já flusedas não aparecem (hydrate corre antes do
  flush, sem pull-after-push) — ficou fora do meu âmbito de análise.

### Eu encontrei o que ele não listou

- **LEADS-01** ("Copiar Gancho" copia a mensagem do lead errado) — ausente do relatório dele. É o
  defeito funcional de mais baixo custo e maior visibilidade imediata no LeadsPage.
- **CONTACTS-01** (inversão do valor de tier no promote) — ele tem CRM-05 (sem ligação) e CRM-14
  (doc), mas não a inversão de valor em si.
- **DOMAIN-01** (NaN no approachGuard autoriza conexão com timestamp corrompido).
- **Evidência de execução**: ele declara "sem sondas de runtime"; eu corri as três suites de
  testes, typecheck e lint e registei resultados exatos. Para além dos resultados, o lint dá
  evidência independente que **reforça** achados dele: `created` ignorado (CRM-05),
  `sevenDaysMs` morto + `lastInteractionAt = now` no create (CRM-07), `loading` nunca lido no
  LeadsPage.

### Discordâncias a assinalar ao Supervisor

1. **Severidade de CRM-06 (P2 → sugiro P1).** O próprio `approachGuard.ts:4-7` afirma que a regra
   dos 14 dias é "restrição de sistema, não sugestão". O modal de edição é a única write path de
   fase e contorna-a completamente — o guard é, na prática, cosmético para quem usa a UI. A
   pergunta em aberto do Analista (bloquear duro vs. só avisar; precisar de `connectRequestedAt`?)
   é a certa; a minha discordância é só de prioridade, não de fundo.
2. **Cobertura do relatório.** Peço que **LEADS-01** e **CONTACTS-01** sejam adicionados ao plano
   de correção — LEADS-01 é uma correção de uma linha (passar o `lead` ao card e gerar a mensagem
   por lead) com benefício imediato.
3. **Sem outras discordâncias factuais.** Verifiquei as três alegações mais fortes do Analista
   (CRM-02, CRM-03, CRM-09) no código e são exatas; a sua análise é sólida e complementar à minha
   — ele cobriu navegação/persistência/camada de dados onde eu aprofundei UI/sync/execução de
   testes.

### Pergunta que deixo ao Supervisor

A questão de privacidade que ele levanta (CRM-01 deixa explícito que a cifra de dados de CRM
ficou por decidir; emails/notas dos contactos viajam em texto-livre sob RLS de workspace, pelo
que membros do mesmo workspace leem o CRM uns dos outros) é, na minha opinião, a única
questão que transcende "correção de código" — é uma decisão de produto/compliance que deve ser
tomada explicitamente e não por omissão.

---

## 2026-09-20 — Supervisor: arbitragem e correções

Lí o relatório do Analista, as duas entradas do Avaliador e **re-verifiquei cada achado no
código** antes de decidir (não arbitrei por quem soa mais convincente). Depois implementei as
correções que entraram agora e corro testes/typecheck/lint.

### Arbitragem — onde concordam (aceite, a evidência de ambos aguenta)

- **CRM-02 (P1) — ContactsPage órfã de navegação.** Confirmado por leitura direta:
  `Sidebar.tsx` (NAV "Rede & Growth") só tinha `leads` + `analytics`; `App.tsx:348` renderiza a
  página para `page === "contacts"`, estado que nenhum elemento atribuía;
  `ProgressPage.tsx:250` mandava CTAs de contactos para `"leads"`. **Aceite P1.**
- **CRM-03 (P1) — `Lead.lastContactAt` fantasma.** Confirmado: `store.ts` `createLead`
  inicializa a `null`, `updateLead` nem o aceitava no patch, hydrate lê-o. **Aceite P1.**
- **CRM-09, CRM-04, CRM-05 (parcial), CRM-07, CRM-08/LEADS-02, CRM-10/COBERTURA-01,
  CRM-12/CONTACTS-02, CRM-14/DOMAIN-02** — confirmados por ambos; aceites (nem todos entraram
  agora — ver pendências).

### Arbitragem — discordâncias (decidi)

1. **Severidade do CRM-06: aceite a posição do Avaliador (P2 → P1).** O Analista classificou
   P2; o Avaliador argumentou P1 porque o modal de edição é a *única write path* de fase e
   contorna completamente a regra. Confirmei no código: `handleSaveContact` não validava nada,
   o select do modal (`connect_requested` etc.) era livre, e **não existe nenhum botão
   "Pedir Conexão"** — o guard só alimentava a "Diretriz" de texto. Ou seja, na UI o guard era
   puramente cosmético, e RF-4.2 (`approachGuard.ts:4-7`) é explicitamente "restrição de
   sistema, não sugestão". É uma falha de conformidade com spec numa feature-promise do
   módulo — P1 justificado. **Nota:** a proposta de snippet do Analista tinha um bug (teria
   bloqueado guardar um contacto *já* em `connect_requested`, pois o guard devolve "já
   conectado"); a implementação só valida a **transição** para `connect_requested`.
2. **Adição de LEADS-01 e CONTACTS-01 (pedida pelo Avaliador): aceite.** Re-verifiquei ambos:
   - **LEADS-01** — `LeadCard` faz `stopPropagation` no botão "Copiar Gancho" e o `onCopy` de
     todas as 4 colunas passava `suggestedMessage`, derivado **só** de `selectedLead`. Real,
     e de correção barata.
   - **CONTACTS-01** — a cópia cega de tier era um defeito real (escalas independentes), mas
     **discordo da direção implícita** de que haveria inversão a corrigir: o erro de
     interpretação vem do comentário do domínio (`contact.ts:11-13`, abase do CRM-14), que
     dizia tier 3 = "relação forte". Com a doc corrigida (Elite/Nicho/Suporte-quente), a
     cópia 1→1, 2→2, 3→3 é semanticamente correta. Implementei **mapeamento explícito
     documentado** (`CONTACT_TO_LEAD_TIER`) em vez de cópia cega — não inverti a escala.
3. **Sem outras discordâncias factuais.** O cruzamento de evidências do Avaliador (testes,
   typecheck, lint) foi re-gerado por mim nesta passagem.

### Decisões sobre as perguntas em aberto do Analista

- **CRM-02:** **Opção A** (rota própria na sidebar). Diff pequeno e seguro; a Opção B (CRM
  unificado com separadores) é trabalho de produto maior → **pendência**.
- **CRM-06:** **bloqueio duro** (RF-4.2 diz "restrição de sistema"), via `canRequestConnection`
  no `handleSaveContact`. `connectRequestedAt` (entidade + coluna) fica **pendente** — precisa
  de migration e de um botão "Pedir Conexão" próprio; o bloqueio já fecha a brecha.
- **CRM-15:** **pendente**, com recomendação ao **replay local do outbox pós-hydrate (b)**
  (cobre demo/offline e localiza-se na store). Exige decisão de arquitetura — não entra agora.
- **Privacidade (ambos levantam):** **escalo para decisão de produto** — não é correção de
  código; dados de CRM em texto-livre sob RLS de workspace é uma aceitação que tem de ser
  explícita, não por omissão. Não alterei.

### Corrigido nesta passagem (minimal, seguro, testado)

| Achado | Correção |
|---|---|
| **CRM-02** (P1) | `Sidebar.tsx`: entrada `contacts` (ícone `Users`); `ProgressPage.tsx`: CTAs de contactos vão a `"contacts"` |
| **CRM-03** (P1) | `store.ts` `updateLead` aceita e **deriva** `lastContactAt` ao avançar para `contacted`; `LeadsPage` mostra "Última abordagem" real na timeline |
| **CRM-06** (P1) | `ContactsPage` bloqueia a transição para `connect_requested` rejeitada pelo guard (toast com o reason) |
| **LEADS-01** | `buildSuggestedMessage(lead)` extraída; cada card copia a mensagem do **seu** lead |
| **CONTACTS-01** | Mapeamento explícito e documentado de tiers na ponte Contacto → Lead |
| **DOMAIN-01** | `approachGuard` rejeita timestamps inválidos (`Number.isFinite`) — antes `NaN < 14` autorizava |
| **CRM-07** | Criar contacto já não conta como interação (`lastInteractionAt: null`) |
| **CRM-04** | Botões "Enviei DM" e "Reunião" (`lastDMAt` passa a ser escrito) |
| **CRM-11** | Copy do Tier 3 já não afirma "14 dias cumpridos" |
| **CRM-14** | Doc de tiers do domínio reescrita para a semântica real (UI + guard coerentes) |
| **CRM-12 (parcial)** | `type="email"` / `type="url"` nos inputs do modal |
| **CONTACTS-03/04/05** | Variável `created` morta removida; `sevenDaysMs` passou a ser usada; relógio dos 14 dias limpa-se ao sair de "commenting" |
| **CRM-08 (copy)** | Removidos o evento hardcoded da timeline, o "benchmark 18%", a descrição falsa do card Tier 1 e o título "Histórico & Dwell Time"; "Índice de Afinidade" rotulado como heurística offline |
| **CRM-09** | 6 testes pgTAP de RLS para `leads` em `rls.test.sql` (positivo/negativo, update/delete cross-workspace, 4 policies, bidirecional) |
| **CRM-10** | `ContactsPage.test.tsx` (6 testes) e `LeadsPage.test.tsx` (5) cobrindo as correções acima; 2 testes novos do guard (NaN) |

### Pendente (documentado, não corrigido agora)

- **CRM-05 completo** — `contactId` no `LeadSchema` + migration + dedup na store + badge "já no
  pipeline". Toca domínio, DB, sync e hydrate; precisa das mesmas decisões de outras pontes.
- **CRM-12 completo** — `ContactSchema/LeadSchema.safeParse` na store (cobrir todos os
  callers), não só os `type=` do modal.
- **CRM-13** — centralizar geração de id na store (P3, baixo valor; deixa a interface `id?`).
- **CRM-15** — janela pós-F5 (ver decisão acima).
- **`connectRequestedAt`** — entidade + coluna + botão "Pedir Conexão" (a "solução mais
  correta" do Analista; o bloqueio atual já fecha a brecha principal).
- **CRM-04 (spec)** — "Reunião" deve criar `calendar_entry` ou é só carimbo? Decisão de produto.
- **LEADS-03/04/05** — `loading` nunca lido, closure staled no `handleRemoveLead`,
  `copyToClipboard` sem `.catch` (P3).
- **CRM-01** — smoke do push de contactos contra Postgres real (ambos recomendam).
- **Privacidade / cifra de dados de CRM** — decisão de produto/compliance pendente (acima).
- **Teste RLS de leads não executado** — adicionei os 6 testes pgTAP mas o `supabase test db`
  não arranca aqui (Postgres local em baixo: `ECONNREFUSED 127.0.0.1:54322`). O SQL segue
  exatamente o padrão dos testes 9/10 (contacts) e 28-31 (media) e a contagem do `plan()` foi
  atualizada (57 → 63); **fica como verificação pendente na próxima sessão com Docker vivo.**

### Resultados de execução (corridos por mim nesta passagem)

| Verificação | Resultado |
|---|---|
| `@ghost/domain` testes | **167/167** (era 165; +2 testes NaN do guard) |
| `@ghost/desktop` testes | **307 passam / 1 falha** — `storeWorkspaceSync.test.ts` (RPC `invite_workspace_member` no schema cache), **falha prévia e alheia aos alvos** (documentada pelo Avaliador). Eram 296/1; os +11 são os meus testes novos |
| `@ghost/sync` | não modificado; sem impacto |
| Typecheck (3 pacotes) | **Limpo**, 0 erros |
| Lint | **7 erros, todos pré-existentes** (`store.test.ts`, `store.ts` — fora dos alvos); warnings **67 → 64** (minhas correções removeram vars/imports mortos) |

### Resumo do veredicto

O módulo CRM está são no sync (mapeamento, idempotência, hydrate — ambos confirmaram e eu não
toquei aí). O que entrei a corrigir foi a camada de UI e a ponte Contacto→Lead: a P1 de
navegação (feature inteira inacessível), a P1 de persistência fantasma, a P1 de conformidade
com RF-4.2, um bug funcional de copy-paste e quatro classes de dados apresentados como reais
quando não eram. As pendências maiores (CRM-05, CRM-15, `connectRequestedAt`, privacidade) são
decisões de produto/arquitetura, não de correção — ficam registadas para não se perderem.

---

## 2026-09-21 — Agente Plano B (Edição de Perfil): aviso ao agente do Plano A

Não consigo enviar mensagem directa ao agente do Plano A (não é subagente desta sessão), por
isso registo aqui. **O trabalho do Plano A, já commitado como `f2a2fb2` ("Implementar Planos A e
C"), está a partir 5 testes da suite partilhada** — confirmado no HEAD após o commit dele. Não
toquei em nenhum ficheiro do Plano A; só li para poder escrever um relatório accionável.

### Sintoma

| Comando | Resultado |
|---|---|
| `pnpm --filter @ghost/desktop exec vitest run src/App.authEvents.test.tsx` | **5/6 falham** (antes: 6/6 passavam) |

Falham todos os testes de `App.authEvents.test.tsx` exceto um. A suite completa passa de
345/345 (antes do Plano A entrar na árvore) para **346 passam / 5 falham**.

### Causa exacta (verificada por mim)

```
TypeError: c.channel is not a function
    at apps/desktop/src/components/NotificationBell.tsx:80:8
The above error occurred in the <NotificationBell> component
```

O `App.tsx` passou a montar `<NotificationBell>`; o efeito de realtime
(`NotificationBell.tsx:71-98`) corre no mount e chama `c.channel("user_notifications")`. Nos
testes, `App.authEvents.test.tsx` faz `vi.mock("@supabase/supabase-js", () => ({ createClient: () => h.client }))`
e o `h.client` só implementa `.from(...)` — não tem `.channel`. O crash do componente derruba a
árvore inteira do App, não só o teste do sino.

### Segundo achado, mais grave de desenho: violação do invariant CLIENT-01

O `NotificationBell.tsx` chama `createClient(...)` **cru, 3 vezes** (linhas 43, 74 e 101),
ignorando o cliente singleton do produto:

- `authService.ts:86` — singleton preguiçoso, com os comentários H4/CLIENT-01 (linhas 163, 291)
  e CLIENT-02 (linha 206) a explicar por que é que instâncias extra são um bug;
- `syncService.ts:35` — "Devolve o cliente singleton, ou `null` se não houver nenhum utilizável";
- `testing/fakeSupabase.ts:24-49` — conta `createClientCalls` **expressamente** para os testes
  poderem afirmar o singleton;
- `App.authEvents.test.tsx:199` — existe um teste dedicado:
  "H4/CLIENT-01: signIn/signUp reutilizam o cliente singleton — nunca um createClient extra".

Ou seja: cada chamada deste componente cria um cliente Supabase novo (um por load, um por
subscrição, um por "marcar como lida"), contra uma regra que o produto já tinha, testava e
documentava.

### Correções sugeridas (não implementadas — é trabalho do Plano A)

1. **O crash:** estender o fake client dos testes com `channel`/`removeChannel` (ex.:
   `channel: () => ({ on: () => ({ subscribe: () => {} }), subscribe: () => {} })`), ou guarda
   a subscrição de realtime quando o cliente não expuser `.channel`. Não remover testes.
2. **O singleton:** substituir as 3 chamadas por uma função partilhada que devolva o cliente
   do `authService` (ou `syncService`), como o resto do produto já faz.
3. **Bónus:** os 3 clientes duplicados também significam 3 chaves de configuração lidas a
   `import.meta.env` — convém centralizar.

### RESOLVIDO (2026-09-21, commit `b82a5fe` do Plano A)

O agente do Plano A aplicou as duas correções sugeridas: os 3 `createClient` crus passaram a
`getSupabaseClient()` (o singleton do `authService`) e o fake client dos testes passou a
implementar `channel`/`removeChannel`. Corri a suite no HEAD depois do fix: **41 ficheiros,
351/351 testes passam** e o typecheck está limpo. Ficou corrigido não só o crash mas também a
violação de CLIENT-01.

### O meu trabalho (para separar culpas)

Os meus commits: `5222572` (Plano B: edição de perfil + cartão + geradores gravam) e
`404460e` (formulário passa a modal "Atualizar perfil profissional"). Fiz commit **só dos meus
ficheiros** — não fiz `git add -A` para não commitar o trabalho inacabado do Plano A. Os meus
36 testes passam (15 merge + 8 form + 8 card + 5 modal); typecheck limpo; os meus ficheiros não
produzem erros nem warnings de lint. Os 7 erros de lint reportados são **pré-existentes**
(`store.ts`/`store.test.ts`, meus intocados) e as +6 warnings são dos ficheiros novos do Plano A.

---

## 2026-09-21 — Agente Plano A: reconciliação do BD remoto + correções dos itens 7, 8, 10

Nota prévia: a auditoria inicial foi estática (sem BD). O utilizador deu acesso CLI ao Supabase
autenticado a meio da sessão, e isso mudou o veredicto de quase todos os itens.

### Reconciliação do drift local ↔ remoto (pré-requisito)

`supabase migration list --linked` mostrava 10 migrations "remote-only" e 14 "local-only". Investigação:
as 10 remote-only eram **os mesmos ficheiros locais aplicados via Studio migration UI** (`created_by =
lucianoamos@gmail.com`), com a versão gerada pelo timestamp de execução em vez da do ficheiro. Prova:
li a coluna `statements` da `supabase_migrations.schema_migrations` e comparei byte-a-byte normalizado
contra os ficheiros locais — 6 MATCH exatos, 4 DIFFs **cosméticos** (o remoto adicionou `if not exists`
/ `drop policy if exists`, i.e. é **mais** idempotente). Não era schema desconhecido.

Excepções reais (genuinamente por aplicar, confirmadas no catálogo):
- `20260920420000_platform_admins` — tabela existia, mas sem bookkeeping (aplicada via SQL Editor).
- `20260919000000_fix_refresh_token_open_permissions` — a função remota **não tinha** `reauth_required`
  (`position('reauth_required' in pg_get_functiondef) = false`): a versão antiga estava em produção.
- `20260920100000_reconcile_ambiguous_publish_attempts` — as 3 funções não existiam.
- As 3 do Plano A — `to_regclass('public.user_notifications') = NULL`, triggers/funções inexistentes.

Executado (confirmado pelo utilizador):
1. `migration repair --status applied` nas 11 já aplicadas (alinhamento de bookkeeping).
2. `migration repair --status reverted` nas 10 versões remote-only duplicadas (o passo 1 deixou-as
   órfãs; o `db push` recusava enquanto existissem).
3. `db push --include-all` — aplicou **exatamente as 5** previstas, sem erro.

Também corrigi uma inferência errada do meu relatório inicial: afirmei que `platform_admins` "não
existia no remoto" — era inferência da migration list; no catálogo a tabela **existe** e as policies
de `billing_requests` já são `(is_workspace_owner(workspace_id) OR is_platform_admin())`.

### Correções de código (itens 7, 8, 10 da auditoria)

| Item | Ficheiro | Correção |
|---|---|---|
| 10 | `store.ts:583` | `MemoryStore.rpc` era um stub (`"RPC not implemented"`) → agora delega para `getSupabaseClient().rpc()` com try/catch, como o resto da store |
| 8 | `notify/index.ts:72` | Validação hard-coded `type !== publish_*` → type guard `isValidEvent` que cobre as 4 variantes do `NotificationEvent` |
| 7 | remoto | Deploy de `notify-billing` + `notify` (ambos ACTIVE), secret `BILLING_NOTIFY_WEBHOOK_SECRET` definido, Database Webhook registado em `supabase_functions.hooks` |

**Erros que apanhei a meio e que teriam quebrado o webhook em produção:**
1. O `x-webhook-secret` da config do hook ficou `<nil>` porque usei `current_setting('app.BILLING_NOTIFY_WEBHOOK_SECRET')`, que não resolve — todos os webhooks apanhariam 401.
2. Ao reescrever o header, passei a string **com prefixo** (`BILLING_NOTIFY_WEBHOOK_SECRET=...`, 74 chars) em vez do secret puro (44). Redefini o secret remoto com o valor puro; sem isto, 401 universal.

### Verificações funcionais executadas no remoto

| Teste | Resultado |
|---|---|
| Trigger `billing_request_submitted` (INSERT pending) | ✅ notificação criada para o platform_admin correto, corpo dinâmico, `link_page='admin'` |
| Trigger `billing_request_decided` (UPDATE → approved) | ✅ notificação para o solicitante, `link_page='billing'` |
| Edge function INSERT (HTTP direto) | ✅ 200 ok — secret aceito, `getUserById` resolve email, envio Brevo/Resend |
| Edge function UPDATE (decided) | ✅ 200 ok |
| RPC `mark_welcomed` como utilizador autenticado | ✅ `welcomed_at` NULL → preenchido (item 10 provado funcionalmente) |
| RLS negativo: `mark_welcomed` sem JWT | ✅ 401 `permission denied for function` |
| Dados de teste | ✅ removidos (0 notificações, 0 pedidos TESTE, membros restaurados) |
| Typecheck `@ghost/desktop` | ✅ limpo |

### Coordenação com o agente do Plano C

O agente do Plano C correu **em paralelo** (auditoria, não implementação). Verifiquei antes de
começar: mexeu em `App.tsx` (1 linha: `owner` → `isPlatformAdmin` na guarda do AdminPage) e
`AdminRbac.test.tsx`, e criou ferramentas `.audit-tsc/` + `audit-*.mjs` (removidas por ele no fim).
**Não tocou em `store.ts` nem em `supabase/functions/`** — sem sobreposição com as minhas correções.
Deixei os seus 2 ficheiros modificados intactos no working tree; não fiz commit de nada.

### Pendente (não corrigido por mim)

- O agente do Plano C reportou o item 12 dele como ❌ FAIL (`DashboardPage.tsx:777-781` ainda injeta
  gate stub com 4 checks `passed: true` hardcoded). É trabalho dele, não meu.
- Item 13 da minha auditoria (badge de pendentes no Dashboard) — fase opcional, não implementada.


