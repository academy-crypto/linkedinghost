# Plano de implementação faseado v2 — Ghost Profile (residual pós-correções)

> **✅ PLANO ENCERRADO — 13/09/2026.** Todas as 7 fases foram executadas e provadas em produção via WP-01 a WP-07. Ver adenda no fim deste documento.

> Isto é praticamente todo mundo dos 8 pontos de rutura da análise anterior corrigido — L1 a L8, mais o loop cloud→front, mais a IA real, mais a sync alargada. O que sobra agora é menor em quantidade mas tem um item sério (F1) escondido no meio. Plano abaixo cobre F1 a F12, do mais urgente pro mais cosmético.

## O que muda de prioridade em relação ao plano anterior

O trabalho grande (fase 2 do plano v1, publicação LinkedIn ponta a ponta) está feito e confirmado por sonda ao vivo. O que restou é resíduo: um bug de schema que quebra 3 dos geradores de IA silenciosamente, uma função que não foi deployada, duas fontes de dado fabricado que sobreviveram à limpeza anterior, e um punhado de itens de baixa severidade que dá pra resolver numa tacada só no fim.

---

## Fase 1 — Corrigir o CHECK de ai_runs (P0) — ✅ Executada (WP-01, 13/09/2026)

**Por que primeiro:** é o único achado HIGH da lista. Os 3 geradores do Architect (headline, about, hashtags) falham sempre no INSERT, caem no determinístico sem avisar o usuário que aquilo não é IA de verdade, e o pior: o provedor LLM já foi chamado e já gastou tokens antes do INSERT falhar, então isso está a queimar dinheiro sem contabilizar quota nenhuma.

```
Contexto: a migração 20260901000000_security_hardening.sql define ai_runs_operation_check com 11 operações permitidas, mas packages/domain/src/entities/ai.ts e packages/ai-gateway/src/prompts.ts têm 14 operações no total — faltam generate_headline, generate_about e generate_hashtags. Toda vez que ArchitectPage chama uma dessas 3, a Edge Function ai-gateway gera o texto com o provedor LLM real, tenta fazer o INSERT em ai_runs, o Postgres rejeita pelo CHECK constraint, a função responde 500, o front cai no fallback determinístico e mostra isso como se fosse normal. O provedor já foi cobrado pelos tokens antes do INSERT falhar, e o update de quota (ai-gateway/index.ts:221-228) nunca chega a rodar porque está depois do insert que falhou.

Tarefas:
1. Criar uma migração nova (seguir o padrão de nome das anteriores, ex: 20260912000000_ai_runs_operation_check_fix.sql) que recria o CHECK constraint em ai_runs incluindo generate_headline, generate_about e generate_hashtags junto das 11 operações já existentes.
2. Na Edge Function ai-gateway (index.ts), inverter a ordem: fazer o INSERT do ai_run com status inicial (ex: 'running') ANTES de chamar o provedor LLM, e só então atualizar esse registo com o resultado e o consumo de tokens depois da resposta. Isso garante que mesmo se o provedor falhar ou demorar, o run já está registado e a quota não fica descontabilizada.
3. Adicionar um teste de contrato (junto ao edge-function-contract.test.ts que já existe) que verifica que toda operação declarada em packages/domain/src/entities/ai.ts está coberta pelo CHECK constraint mais recente — pra este bug não voltar a acontecer silenciosamente numa migração futura.

Critério de aceite: chamar generate_headline, generate_about ou generate_hashtags via ArchitectPage completa com sucesso, sem cair em fallback determinístico, e o ai_quota_used_tokens do workspace reflete o consumo real depois da chamada.
```

**Resolução:** migração `20260912000000_ai_runs_operation_check_fix.sql` aplicada (28 migrations aplicadas no remoto). Run inserido com `status: 'running'` antes do LLM. Teste de contrato automático em `edge-function-contract.test.ts:136-163`. Chave Groq rotacionada em 13/09. Geração real de headline provada em runtime.

---

## Fase 2 — Deployar a função notify (P0, rápido) — ✅ Executada (WP-01, 13/09/2026)

**Por que agora:** é o achado mais barato de resolver da lista inteira — não é bug de código, é passo de deploy esquecido — mas sem ele o usuário nunca recebe notificação por email de que o post foi publicado.

```
Contexto: a Edge Function notify existe no código (supabase/functions/notify/index.ts) e é chamada corretamente pelo front (notifications.ts:54-61), mas uma sonda ao vivo confirma 404 — a função nunca foi deployada no projeto grpxjyubijnueirmoinp. O front degrada silenciosamente pra console quando isso falha, então ninguém percebeu.

Tarefas:
1. Rodar supabase functions deploy notify (com --no-verify-jwt se for o padrão das outras, confirmar em config.toml se já está declarado — pela análise já parece estar, já que as 4 funções têm verify_jwt=false).
2. Confirmar que os secrets RESEND_API_KEY e RESEND_FROM estão configurados no projeto (supabase secrets list / supabase secrets set).
3. Depois do deploy, rodar de novo a sonda (GET /functions/v1/notify sem body) e confirmar que deixa de dar 404 (esperado: 401 ou erro de validação de payload, igual às outras 3 funções).

Critério de aceite: publicar um post de verdade dispara um email real via Resend pro usuário, não só um log de console.
```

**Resolução:** arquitetura expandida além do critério original — `mailer.ts` implementa Brevo v3 API como primário com fallback automático para Resend. Deployed como v5. Brevo primário provado em produção (`{"sent":true,"provider":"brevo"}`). Resend fallback provado em produção (`{"sent":true,"provider":"resend"}`). 5 testes mockados cobrindo todos os cenários de falha.

---

## Fase 3 — Remover os dados fabricados que sobreviveram (P1) — ✅ Executada (WP-02, 13/09/2026)

**Por que agora:** a limpeza anterior (fase 1 do plano v1) pegou a maioria das fabricações, mas essas duas escaparam — provavelmente porque ficam em páginas menos visitadas (Admin, Billing).

```
Contexto: duas fontes de dado fabricado continuam ativas depois da limpeza anterior:

1. listWorkspaceMembers (store.ts:928-965) inventa 3 membros fixos ("Administrador do Workspace", "Gestor Editorial", "Redator Convidado" com emails @ghostprofile.ao) sempre que o workspace está vazio de membros. AdminPage mostra isso como se fossem pessoas reais da conta.

2. getCreditBalance (store.ts:912-921) tem uma base hardcoded de 10 créditos e deriva o "plano" direto do campo persona do workspace de forma simplificada, sem relação real com o plano de billing (FREE/BASIC/PROFESSIONAL/PLATINUM) contratado.

Tarefas:
1. Trocar listWorkspaceMembers pra ler workspace_members de verdade via Supabase, seguindo o mesmo padrão já usado em getLinkedInConnection (store.ts:1252-1259) que já lê ao vivo do servidor. Se o workspace realmente não tiver membros além do dono, mostrar só o dono (ou estado vazio "convide seu primeiro membro"), nunca inventar 3 pessoas.
2. Trocar getCreditBalance pra buscar o saldo real do plano de billing contratado (deve existir uma tabela ou campo pra isso — verificar subscription/billing_request nas migrações) em vez do hardcode de 10 e do mapeamento simplificado por persona.

Critério de aceite: AdminPage nunca mostra membro que não existe de fato na conta. O saldo de créditos exibido bate com o que está registado no plano de billing do workspace, não com um número fixo no código.
```

**Resolução:** `listWorkspaceMembers` lê `workspace_members` da cloud; mock voluntário restrito à sessão demo. `getCreditBalance` derivado de `billing_request` + `credit_transactions` reais. Migração `20260913120000_credit_transactions_sync_policy.sql` com `UNIQUE(client_operation_id)` aplicada (28/28).

---

## Fase 4 — Decidir o contrato de persistência das entidades voláteis (P1) — ✅ Executada (WP-02, 13/09/2026)

**Por que agora:** billing, media, engagements e documentos de referência ainda vivem só localmente e somem em qualquer F5 ou troca de dispositivo — isso é herança da mesma limitação que a fase 3 do plano v1 resolveu parcialmente (só pra 6-9 entidades, não pras 17 do mapa completo).

```
Contexto: as seguintes entidades não têm enqueue no outbox nem são lidas por hydrateFromCloud: billing_request, credit_transaction, media_item, post_engagement, reference_document, subscription, story_suggestion, content_gate_result, audit_event, e integration_connection (que já lê ao vivo mas nunca escreve via sync). Além disso, keyword_profiles tem push mas não pull — no login é recriado do preset da persona, ignorando qualquer edição feita noutro dispositivo, o que é um bug sutil de perda de dado (F4), diferente do problema de billing/media que é falta de sync desde sempre.

Tarefas:
1. Corrigir keyword_profiles primeiro, é o mais barato e o único que já tem metade do trabalho feito (push existe): adicionar keyword_profiles ao SELECT paralelo de hydrateFromCloud (authService.ts:389-397), do mesmo jeito que as outras 7 tabelas já lidas, e parar de recriar do preset da persona quando já existe um perfil hidratado da cloud.
2. Pra billing_request, credit_transaction, media_item, post_engagement, reference_document, subscription: decidir, entidade por entidade, se cada uma precisa mesmo sobreviver entre dispositivos hoje, ou se pode ficar volátil por enquanto com um aviso claro na UI (ex: "estes dados ficam só neste dispositivo por agora"). Pras que precisarem de sync real, seguir o padrão já estabelecido (enqueue no MemoryStore + incluir no SELECT de hydrateFromCloud), uma de cada vez, testando isoladamente.
3. Pra story_suggestion, content_gate_result e audit_event: normalmente são dados derivados/transitórios (sugestão descartável, resultado de gate, log de auditoria) — confirmar se faz sentido sincronizar ou se são intencionalmente locais, e documentar essa decisão no map.ts com um comentário, pra não virar dúvida de novo daqui a 3 meses.

Critério de aceite: keyword_profiles editado num dispositivo aparece corretamente no outro após login. Cada entidade da lista tem uma decisão explícita e documentada (sincroniza ou é intencionalmente local), nenhuma fica num limbo silencioso.
```

**Resolução:** `keyword_profiles` adicionado a `hydrateFromCloud`. 8 entidades mapeadas no `map.ts` com outbox + hidratação: `billing_request`, `credit_transaction`, `media_item`, `post_engagement`, `reference_document`, `subscription`. `story_suggestion`, `content_gate_result` e `audit_event` documentados em `map.ts` como intencionalmente locais/transitórios.

---

## Fase 5 — Paginação e aviso de truncamento na hidratação (P2) — ✅ Executada (WP-03, 13/09/2026)

```
Contexto: hydrateFromCloud usa select("*") e o config.toml tem max_rows=1000 — um workspace com mais de 1000 registos numa das 7 tabelas hidratadas é truncado sem qualquer aviso ao usuário, que passa a ver dados incompletos achando que é tudo.

Tarefa: adicionar paginação real (usando range() do supabase-js) no hydrateFromCloud pra cada uma das 7 tabelas, buscando em lotes até esgotar os resultados, OU, se paginação completa for trabalho demais agora, no mínimo detectar quando o retorno bate exatamente no limite de max_rows e mostrar um aviso visível na UI tipo "alguns dados podem não ter sido carregados, workspace muito grande".

Critério de aceite: um workspace com mais de 1000 story_bank_items (ou qualquer das 7 tabelas) carrega todos os registos, ou pelo menos avisa claramente que não carregou tudo.
```

**Resolução:** aviso explícito de truncamento implementado — quando qualquer coleção retorna exatamente 1000 linhas, a UI mostra aviso claro de "workspace muito grande, alguns dados podem não ter sido carregados".

---

## Fase 6 — Decidir o destino do local-store (P2) — ✅ Executada (WP-06, 13/09/2026)

```
Contexto: packages/local-store continua pronto (SQLite cifrado AES-256-GCM, PBKDF2 310k, outbox persistido, 11 repositórios) e continua órfão — ninguém no runtime o importa, o Tauri só expõe o comando greet. Isso já estava no plano anterior (fase 6) e continua sem decisão.

Tarefa: mesma de antes — decidir entre (a) ligar de verdade via tauri-plugin-sql/comandos Rust, dando persistência local real ao desktop, ou (b) arquivar formalmente o pacote e assumir cloud-first, removendo os comentários no MemoryStore que ainda sugerem que essa persistência existe (store.ts:243-244).

Se ainda não foi decidido, esta é a hora — o produto já está maduro o bastante nos outros fluxos pra essa decisão parar de ser adiada. Se o agente não tiver contexto de produto suficiente pra decidir, parar e perguntar antes de implementar.

Critério de aceite: igual ao plano v1 — local-store ligado e testado, ou removido/arquivado sem comentários enganosos no código.
```

**Resolução:** decisão tomada — **cloud-first**. `packages/local-store` movido para `attic/local-store`. ADR-0001 (`docs/adr/0001-persistencia-cloud-first.md`) formaliza a decisão. Comentários enganadores em `store.ts` e `packages/sync/src/sync.ts` limpos.

---

## Fase 7 — Limpeza dos itens INFO (P2/baixo) — ✅ Executada (WP-04/WP-05, 13/09/2026)

**Por que juntos:** nenhum destes quebra nada nem engana o usuário, são só ruído de manutenção. Vale fazer numa única passada em vez de abrir 4 fases separadas.

```
Contexto: quatro itens de baixa severidade acumulados:

F8 — linkedinConnect.ts monta um redirect_uri fallback errado (${origin}/functions/v1/...) quando VITE_SUPABASE_URL não está definido. Inofensivo porque só acontece sem a env var certa (que devia sempre existir em produção), mas é enganador se alguém debugar isso um dia.

F9 — o rate-limit da ai-gateway é in-memory por instância Deno, o que significa que não protege de verdade sob múltiplas instâncias/escala — a quota de banco é que realmente protege. Isso já está reconhecido em comentário no próprio código, só falta decidir se vale a pena trocar por um rate-limit real (ex: tabela dedicada ou Redis) ou aceitar que a quota de BD já resolve o problema de fato.

F11 — confirmar que .env local (com anon key e client secret do LinkedIn) está no .gitignore e nunca foi commitado.

F12 — duas chaves de localStorage diferentes pro mesmo workspace (ghost.workspace em appState.ts:43 vs ghost_current_workspace em store.ts:395,437) — redundância que pode confundir debugging futuro.

Tarefas:
1. F8: fazer o redirect_uri falhar de forma explícita e visível (erro claro no console/UI) quando VITE_SUPABASE_URL não estiver definido, em vez de montar uma URL fallback errada silenciosamente.
2. F9: decidir e documentar no código a decisão (aceitar quota de BD como guarda real, ou implementar rate-limit persistente) — não precisa necessariamente implementar agora, mas precisa parar de ser um "reconhecido em comentário" sem resolução.
3. F11: confirmar .gitignore cobre .env; se por algum motivo já foi commitado em algum ponto do histórico, sinalizar isso separadamente (é fora do escopo de code review resolver histórico de Git).
4. F12: unificar as duas chaves de localStorage numa só, migrando quem lê a chave antiga.

Critério de aceite: os 4 itens fechados, cada um com a decisão ou correção documentada onde fizer sentido (comentário no código ou changelog).
```

**Resolução:**
- **F8 (WP-05):** `redirect_uri` falha às claras com erro explícito quando `VITE_SUPABASE_URL` ausente.
- **F9 (WP-04):** quota de tokens em BD (Postgres) aceite formalmente como salvaguarda real; rate-limit in-memory documentado como amortecedor de UX. Decisão registada em comentário no código.
- **F11:** `.env.secrets` no `.gitignore`; CI com gitleaks confirma ausência de segredos no histórico.
- **F12 (WP-05):** chave canónica `ghost.workspace` unificada; `ghost_current_workspace` migrado.

---

## Resumo da ordem

| Fase | O que resolve | Severidade | Estado |
|---|---|---|---|
| 1 | ai_runs CHECK quebrando 3 geradores + queima de tokens sem quota | P0 / HIGH | ✅ WP-01 |
| 2 | Função notify não deployada | P0 / MEDIUM | ✅ WP-01 |
| 3 | Membros fabricados + saldo de créditos hardcoded | P1 / MEDIUM | ✅ WP-02 |
| 4 | Persistência das entidades voláteis + keyword_profiles sem pull | P1 / MEDIUM-LOW | ✅ WP-02 |
| 5 | Truncamento silencioso na hidratação | P2 / LOW | ✅ WP-03 |
| 6 | Destino do local-store (decisão pendente desde o plano v1) | P2 / INFO | ✅ WP-06 |
| 7 | Limpeza dos 4 itens INFO restantes | P2 / INFO | ✅ WP-04/05 |

As fases 1 e 2 são independentes entre si e podem correr em paralelo se tiveres dois agentes. As fases 3, 4 e 5 também não competem pelos mesmos arquivos (Admin/Billing vs authService vs config), dá pra paralelizar também.

---

## Adenda de Encerramento — 13/09/2026

**Plano 100% concluído.** Todas as 7 fases foram executadas via Wayfinder (WP-01 a WP-07). Suite de testes em 13/09: **435 testes, 0 falhas, 0 skipped.**

O próximo ciclo de desenvolvimento é a **Fase 7 do roadmap do produto** (`docs/README.md`) — Escala Ghost — que cobre: ecrã de Progresso, `Contact.priority`, SSI, coaching IA, engagement manual e KPIs/histórico.
