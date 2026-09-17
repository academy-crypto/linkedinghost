# Ghost Profile — Plano de Correção e Implementação

> Base: auditoria de código `d45e3c0d5c26` (16/09/2026) + roadmap `novas-features.md`.
> Ordem pensada por risco e por dependência técnica, não por facilidade. Cada fase lista o objetivo, o que mexer, e o critério de aceite. O agente do IDE não avança de fase sem o critério de aceite da anterior confirmado.

---

## Fase 0 — Conter risco antes de construir em cima

Objetivo: parar de mentir pros números e pro utilizador antes de adicionar mais lógica em cima de uma base que engana.

1. **`PublishDialog` em modo demo não pode marcar post como publicado.** Hoje chama `onPublished(item.id)` mesmo sem tocar o LinkedIn (`PublishDialog.tsx:45`). Separar claramente estado "simulado" de estado "publicado real"; só a resposta confirmada de `linkedin-publish` pode setar `published`.
2. **`linkedin-publish` valida conteúdo antes de aceitar.** Hoje aceita `text` arbitrário sem checar `approved` nem se o `content_items` pertence ao workspace do token (`index.ts:55,61-63,133-140`). Adicionar validação server-side.
3. **Lock de publicação na BD**, não só idempotência em memória do processo (`scheduler.ts:37-40`). Duas instâncias da app hoje podem publicar o mesmo item duas vezes. Um `UPDATE ... WHERE status = 'pending' RETURNING` ou equivalente resolve.
4. **FK real em `calendar_entries.content_item_id`** (hoje sem FK, `20260107000000_remaining_entities.sql:20`) e corrigir `content_items.story_bank_item_id` sempre `null` no gerador local (`generate.ts:296`). Sem isso a rastreabilidade história→post não existe na prática, e a Fase 4 depende disso.
5. **Corrigir copy que promete mais do que existe**: `README.md:105`, `ProgressPage.tsx:1080`, `AnalyticsPage.tsx:206`, `ConciergePage.tsx:758`. Alinhar texto visível ao que de facto roda.
6. **Resolver contradição de documentação**: `docs/linkedin-matriz-campos-escopos.md:18` diz "sem refresh automático de token", o código tem refresh (`linkedin-publish/index.ts:158-238`). Atualizar doc.

Critério de aceite: nenhum post pode aparecer como "publicado" sem ter saído de facto pelo LinkedIn; nenhuma FK partida entre história, conteúdo e calendário.

---

## Fase 1 — Agendamento sai do cliente

Objetivo: publicar não pode depender da app estar aberta.

**Decisão de arquitetura aprovada:** Supabase Cron + Edge Function com `service_role`, não manter no cliente com lock só. A opção de lock no cliente resolve a duplicação entre instâncias mas não cumpre o critério de aceite (continua a exigir a app aberta), por isso fica descartada.

1. Função agendada server-side com `service_role`, substituindo o `setInterval(60_000)` do renderer (`App.tsx:218`). Segredo `service_role` a ser gerido com o mesmo cuidado dos outros segredos no Vault, nunca exposto ao cliente.
2. Desenhar o registo de auditoria de publicação (quem/quando/por que via disparou, sucesso ou falha) já como parte desta função, não como adendo depois.
3. Persistir o estado do agendamento na BD (não em memória do processo).
4. Aplicar o mesmo lock da Fase 0 no caminho server-side.
5. Confirmar as 32 migrations e o deploy das 4 Edge Functions no ambiente remoto (`grpxjyubijnueirmoinp`); resolver a contradição de `docs/issue-tracker.md:400` (22 tabelas) contra as 32 migrations do repositório.

Critério de aceite: com a app fechada, um post agendado publica na hora certa.

---

## Fase 2 — Onboarding vira dado, e o dado chega ao motor

Objetivo: a camada de personalização que hoje não existe (ai-gateway não injeta `profile_snapshot` nem `voice`, `prompts.ts:184-190`) passa a existir de facto.

1. Estender o schema de onboarding para capturar: nicho/Topic DNA, tom de voz, frases e enquadramentos banidos, público alvo prioritário, nível de carreira (reaproveitar o esqueleto P1–P5 já existente) cruzado com o nicho como campo livre.
2. Mover `voice` de local (`store.ts:605`) para dado persistido no workspace, ligado ao utilizador autenticado.
3. `ai-gateway` passa a ler esse perfil server-side e injeta no prompt em vez de depender só das `variables` livres enviadas pelo cliente (`bridgeSchema.ts:22`).
4. Atualizar `prompts.ts` pra consumir os campos reais em vez do texto genérico "tom definido pelo utilizador" que hoje não chega ao modelo (`prompts.ts:19`).

Critério de aceite: dois workspaces com nichos diferentes geram conteúdo visivelmente diferente a partir do mesmo prompt base, sem editar código.

---

## Fase 3 — CRM: ligar a UI ao schema que já existe

Objetivo: o schema já tem `tier` e `connection_phase` (`20260830143654_contact_tier_phase.sql:9-14`); falta só a UI e a lógica de pipeline.

**Decisão de produto aprovada:** a API oficial do LinkedIn não expõe atividade de terceiros, logo não há como inferir a fase automaticamente a partir do LinkedIn. A fase avança por evento registado pelo utilizador, não por inferência silenciosa. É a opção honesta: a fase reflete o que de facto aconteceu, não uma suposição do sistema.

1. `ContactsPage` passa a mostrar e editar tier (1/2/3) e fase de relação, não só Nome/Empresa/Função/Tags/Prioridade.
2. Implementar a máquina de estados da Parasitagem Ética como eventos de um clique: "Comentei", "Enviei pedido de conexão", "Enviei DM". Cada clique avança a fase e grava o timestamp em `last_dm_at` / `comment_activity_started_at`, que já existem no schema mas não são usados.
3. Alerta automático quando uma relação ativa passa 7 dias sem interação, calculado sobre esses mesmos timestamps. O alerta sugere a próxima ação, não muda a fase sozinho.
4. Gerador de script de DM por tier e por situação (valor, reconexão, nota de pedido de conexão).

Critério de aceite: um contacto só avança de fase quando o utilizador regista a ação correspondente; o alerta de 7 dias aparece sem intervenção, mas nunca avança a fase por conta própria.

---

## Fase 4 — Fluxo de geração em tempo real (Comentar / Criar Post)

Objetivo: o núcleo da nova experiência descrita em `novas-features.md`. Depende da Fase 0 (FK) e da Fase 2 (personalização).

1. **Comentar**: sessão onde o utilizador cola um post alheio. O agente cruza a regra universal de comentário estratégico com o perfil do workspace (Fase 2) e devolve 2 opções com ângulos genuinamente diferentes, não variações da mesma frase.
2. **Criar Post**: utilizador descreve uma situação/história. O agente devolve 2 versões com famílias de hook diferentes, usando o Topic DNA do workspace.
3. Comentário escolhido grava automaticamente numa thread do CRM (Fase 3), ligado ao contacto ou ao post original.
4. Post escolhido grava no Banco de histórias ou direto no Calendário, com FK real (Fase 0) preservando a rastreabilidade história→post.

Critério de aceite: escolher uma opção em qualquer um dos dois fluxos produz, sem passo manual extra, um registo correto no CRM ou no Calendário.

---

## Fase 5 — Memória de preferência

Objetivo: hoje não existe nenhum mecanismo de preferência persistente (sem embeddings, sem tabela de feedback, confirmado na auditoria).

1. Nova tabela `content_choices` (workspace_id, contexto, opções geradas, índice escolhido, timestamp).
2. Score simples de preferência por workspace (ex. peso entre estilo direto e estilo narrativo), recalculado a cada escolha.
3. O motor de geração (Fase 4) lê esse score e ajusta as duas opções futuras pra ficarem mais próximas do padrão do utilizador, sem exigir configuração manual.

Critério de aceite: depois de N escolhas consistentes, as opções geradas mudam de perfil sem o utilizador mexer em nenhuma definição.

---

## Fase 6 — Analytics real (o que a API permite)

Objetivo: parar de mostrar número fixo como se fosse dado real.

1. Substituir constantes hardcoded (`AnalyticsPage.tsx:644,655-656`, `hookScore` fixo em `CalendarPage.tsx`) por cálculo sobre dado real disponível.
2. Deixar explícito na UI o que é autoreportado (SSI, `maturity_snapshots.self_reported_ssi`) versus o que vem de API, já que `r_organization_social` não está disponível pra perfis pessoais e métricas por post continuam manuais.
3. Construir histórico de SSI por workspace (série temporal, não só valor do dia).

Critério de aceite: todo número visível no Analytics tem origem rastreável (input manual, cálculo local sobre dado real, ou API), nenhum é constante de código.

---

## Fase 7 — Media e identidade visual (menor prioridade, depois das anteriores)

1. `media_items` passa a guardar estilo/paleta por workspace, não só ficheiro.
2. Persistir identidade visual entre sessões de geração de imagem, evitando reiniciar do zero a cada prompt.

Critério de aceite: duas gerações de imagem no mesmo workspace, em sessões diferentes, mantêm consistência visual sem o utilizador repetir instruções de estilo.

---

## Validações de runtime pendentes (rodar em paralelo às fases acima)

- Ciclo OAuth completo ponta a ponta com conta de teste real (autorizar → callback → `/v2/userinfo` → publicação com `x-restli-id`).
- Primeiro `INSERT` real em `ai_runs` para as operações do fix `20260912000000`.
- Confirmação de que TanStack Router/Query (listado na stack) está de facto em uso, já que a navegação observada usa estado de página em `appState.ts:124`.

---

---

## Decisões fechadas — resposta ao adendo (16/09/2026)

> O agente do IDE entregou um adendo com 5 erros bloqueantes e 6 decisões em aberto. As correções técnicas (locks, backfill, `contact_events`, `publish_attempts`) ficam como desenhadas no adendo. A ordem de execução revista da secção 5 do adendo fica adotada tal como está, incluindo antecipar a verificação do remoto pro passo 0 e commitar `novas-features.md` no passo 0b.

| Decisão em aberto | Escolha | Justificação curta |
|---|---|---|
| Âmbito da Fase 7 | **(a) Reduzir o âmbito.** Organizar media por workspace e guardar `visual_identity` (paleta + diretrizes) como contexto pro utilizador aplicar manualmente. Sem motor de geração de imagem por agora | Cumpre a intenção de "não reiniciar do zero" sem abrir uma fase inteira nova em cima de um motor que não existe. Trazer geração de imagem pra dentro (opção b) fica registado como possibilidade futura, não descartado |
| Retenção na Fase 5 | Opções geradas **contam para a quota de tokens** (o custo já foi pago na geração, escolhida ou não). Reter o texto completo das duas opções por 90 dias ligado ao evento de escolha; depois disso purgar o texto e manter só metadata (índice escolhido, características do hook) suficiente pro score de preferência continuar a funcionar | Evita acumular conteúdo sensível indefinidamente sem perder o sinal de aprendizagem |
| Ownership de `contact_events` | **Por workspace**, consistente com o resto do sistema (RLS já usa `is_workspace_member` em todo o schema) | Uma exceção por utilizador quebraria o padrão sem motivo forte; a equipa partilhar o histórico de relação com um contacto é o comportamento esperado num CRM de workspace |
| Motor 1→7 vs Fase 4 | Fase 4 entrega **1 formato primeiro** (post), pra validar o ciclo completo (2 opções → escolha → CRM/Calendário) com risco mínimo de schema. Motor 1→7 vira **Fase 4b**, depois da Fase 5, só depois do ciclo de 1 formato estar provado em produção | Evita mexer no `ai_runs.operation` CHECK e no `ContentType` duas vezes. `newsletter` e `mentoria` ficam parqueados, não descartados — decisão de produto sobre esses dois formatos fica para quando a Fase 4b arrancar |
| Banco de evidências | **Opção (b)**: tabela nova `workspace_evidence` (claim, número, fonte, data), com o gate a recusar número citado sem fonte registada | É a única opção que impede o modelo de inventar número, que é o risco real identificado pelo próprio agente |
| Comportamento em `ambiguous` | **Avisar e o utilizador confirma manualmente** ("confirmo que saiu" / "não saiu, tentar de novo"). Sem tentativa automática de reconciliar por leitura de posts | Reconciliar automaticamente exigiria ler o próprio feed publicado, que não está no âmbito nem foi desenhado; republicar às cegas é o dano mais visível que existe, evitar isso vale mais que resolver a ambiguidade sozinho |
| Concierge ↔ ai-gateway (`CONC-01`) | **Fora do plano atual.** Fica registado como pré-requisito do módulo Interview do roadmap, não entra em nenhuma fase 0–7 | Nenhuma fase atual depende disso; só bloqueia trabalho futuro fora deste plano |

**Ordem de arranque confirmada:** passo 0 (verificar remoto) e 0b (commitar `novas-features.md`) primeiro, seguidos de 1 (Fase 0.5+0.6, copy e docs) e 2 (Fase 0.1, demo não publica) em sequência imediata, sem esperar pelas migrations mais arriscadas.

---

## Fora de escopo deste plano

- Compliance-audit (ISO 27001, Lei 23/11, PCI-DSS) não entra no Ghost Profile genérico; pertence ao SecureHotel Pro / SecureHotel Intelligence.
- Interview prep e Document-forge ficam registados como próxima onda, depois das Fases 0–5 estarem estáveis.
