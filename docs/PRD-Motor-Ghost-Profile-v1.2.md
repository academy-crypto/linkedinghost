# PRD — Motor Ghost Profile: Adaptação das Skills do Sindicato de Carreira

**Autor:** Luciano Amós
**Versão:** 1.2 — corrigida face ao código real (v1.1 tinha P1–P6 factuais, G1–G3 de dados em falta, e âmbito oculto de persistência)
**Data:** 30/08/2026
**Destinatário deste documento:** agente de implementação (Claude Code ou equivalente)

---

## 0. Como usar este documento

Isto não é uma tarefa de código. É uma especificação de produto. Antes de tocar em qualquer ficheiro:

1. Lê o documento inteiro.
2. Lê os 16 ficheiros de origem listados na secção 4 (estão em `SKILL_REFERENCE/` ou equivalente no repositório).
3. Produz um **plano de implementação completo** — fases, tarefas por ficheiro, contratos de dados, testes, critérios de aceitação — antes de escrever uma linha de código de produção.
4. Esse plano é o teu entregável desta primeira passagem. Implementação só arranca depois de o plano ser validado.
5. Onde este PRD e os ficheiros de origem entrarem em conflito, este PRD vence — ele já é a síntese revista das 16 fontes.
6. Onde este PRD e o **código do motor já implementado** entrarem em conflito, a resolução está documentada no apêndice A (não assumir que o PRD sobrescreve código existente sem decisão explícita).
7. Se algo estiver ambíguo ou insuficiente para decidir, marca como pergunta em aberto na secção 10. Não adivinhes regras de negócio.

---

## 1. Contexto

O Luciano geriu, durante meses, um sistema de orquestração baseado em prompts e ficheiros markdown — o "Sindicato de Carreira" — para produzir conteúdo LinkedIn, gerir networking, preparar entrevistas e auditar o próprio perfil e a conformidade do HCTA. Esse sistema funcionava por cópia manual de prompts para um chat de IA, com 16 ficheiros de skills a fazer de base de conhecimento.

Existe agora uma aplicação de produto ("Ghost Profile") com uma arquitetura própria (`packages/domain`, `ai-gateway`, `content-engine`, `concierge`, `gate.ts`, `maturity/compute.ts`). Uma auditoria já foi feita por subagentes, ficheiro a ficheiro, e produziu um mapeamento completo de "o que cada skill sabe" para "onde isso encaixa no motor". Esse mapeamento está consolidado neste PRD.

O objetivo agora é transformar esse conhecimento disperso em prompts avulsos em lógica de negócio determinística, testável e reutilizável dentro da aplicação — sem depender de o Luciano colar prompts manualmente.

---

## 2. Objetivo e critérios de sucesso

**Objetivo:** o motor Ghost Profile deve, sozinho, ser capaz de gerar conteúdo, mensagens de networking, diagnósticos de performance e auditorias de perfil/compliance com o mesmo rigor tático e a mesma voz que os 16 documentos de skills descrevem — sem exigir que o utilizador cole prompts longos manualmente.

**Critérios de sucesso (aceitação do produto, não de uma tarefa isolada):**

- Nenhum texto gerado pela aplicação contém as palavras/expressões banidas nem as transições assinaladas como "assinatura de IA" (ver secção 7.1). Isto é validado automaticamente, não por revisão manual.
- Um post, comentário ou mensagem gerado pela app passa no `validateWriting` sem violações bloqueantes — e o CTA não usa "o que achas?" ou equivalentes marcados como genéricos nos docs.
- O dashboard de analytics deixa de mostrar só métricas brutas (likes, impressões) e passa a mostrar score ponderado e diagnóstico acionável por post.
- Cada contacto no CRM tem tier, fase de relação e um próximo passo sugerido — não é uma lista estática.
- O perfil e a operação HCTA podem ser auditados dentro da app (perfil: headline/keywords/ATS; compliance: ISO 27001/PCI-DSS/Lei 23-11/LGPD-GDPR) sem sair para um documento externo.
- Todos os catálogos de regras (palavras banidas, hooks, keywords por tier, checklists de compliance, vocabulário de poder) vivem num único lugar tipado, não duplicados em vários prompts.

---

## 3. Fora de âmbito (nesta fase)

- Publicação automática no LinkedIn (a app gera e prepara conteúdo; publicar continua manual).
- Scraping de dados do LinkedIn (proibido — ver ADR-004 e threat model do repositório).
- Simulador multi-turn de entrevista com voz/áudio.
- Geração automática de imagens/carrosséis (a direção de arte visual `referencia_imagens_linkedin.md` fica registada como referência, mas a geração de imagem não entra nesta fase).
- Upload de ficheiro `.xlsx` de analytics (o parser de xlsx fica para fase futura; nesta fase o utilizador insere métricas manualmente).
- Qualquer automação que envie mensagens sem revisão humana antes do envio.

---

## 4. Fontes de verdade (ficheiros de origem)

Fonte-mestra: `linkedin base knowlogg.md` — "THE LINKEDIN INTELLIGENCE BASE" (21 fontes analisadas, v2.0). Não é uma skill operacional como as outras; é a camada de conhecimento do algoritmo (360Brew, Topic DNA, Interest Graph, multiplicadores de SSI, framework C.A.R.E.) que calibra todas as restantes. Onde qualquer skill operacional pedir uma decisão de formato, frequência ou prioridade de ação, esta fonte tem precedência — é o "porquê" por trás das regras táticas das outras 15.

Bloco Ghostwriting (5): `ghostwriter.md`, `ghostwriter (1).md`, `Guia de escrita humana.MD`, `guia_uso_prompts.md`, `referencia_imagens_linkedin.md` (referência visual só — sem RF nesta fase)

Bloco Analytics (3): `analistcs.md` (v2.1), `analytics.md` (v2.0, referido no relatório), `analytics (1).md` (v2.2 — canónico)

Bloco Networking & Interview (4): `networking (1).md` (v2.2 — canónico), `interview (1).md`, mais as versões v2.0 equivalentes referidas no relatório

Bloco Perfil/Compliance/Orquestração (3): `profile-auditor.md`, `compliance-audit.md`, `sindicato-orchestrator.md`

**Regra de precedência entre versões duplicadas:** os ficheiros marcados `(1)` são canónicos (v2.2, incluem Protocolo 48h e Funil de DMs). As versões v2.0 sem sufixo devem ser arquivadas depois da extração — não continuar a mantê-las como referência viva, para evitar drift entre cópias quase idênticas.

---

## 5. Princípios de arquitetura

1. **Um único módulo de regras de escrita, não quatro cópias.** A "Regra de Escrita" aparece replicada, quase palavra por palavra, em `ghostwriter`, `networking`, `interview`, `analytics`, `compliance-audit` e `profile-auditor`. No motor, isto é um módulo partilhado (`writingRules`) consumido por todas as operações de geração — nunca reescrito por operação.
2. **Catálogos tipados, não texto solto em prompts.** Palavras banidas, transições proibidas, hooks por categoria, keywords por tier, checklists de compliance, vocabulário fraco→forte, métricas e histórias confirmadas — tudo isto é dado estruturado em `packages/domain`, não markdown embutido num prompt. Os prompts referenciam o catálogo; não o duplicam.
3. **Validação determinística pós-geração, não confiança cega no modelo.** Nenhuma regra de escrita (sem travessões, sem clichê, título sem maiúsculas por palavra, checklist de hook) depende só da instrução ao modelo. Corre um validador determinístico (regex/regras) depois da geração. Se falhar, ou regenera com feedback específico, ou sinaliza ao utilizador o que falhou.
4. **Fallback sem IA sempre que possível.** Diagnósticos de padrão (ex.: "alcance alto + poucos comentários"), cálculo de SSI, score ponderado de posts e classificação de compliance são lógica determinística, não chamadas ao modelo. IA entra só para geração de texto livre (posts, mensagens, comentários) e para simulação de entrevista.
5. **Nenhuma chave nem dado sensível no cliente.** Mantém o ADR-004 existente. Nada de scraping do LinkedIn.
6. **Guardrails de confidencialidade são código, não boa vontade.** A regra "nunca nomear o HCTA em posts públicos", os 3 níveis de referência ao empregador, e a proibição de expor dados de hóspedes/operação, aplicam-se como validação obrigatória no `gate.ts` — bloqueiam a publicação de qualquer output que viole isto, não são só uma instrução no prompt.
7. **A lógica determinística vive em `packages/domain` ou `content-engine`, não no `ai-gateway`.** O `ai-gateway` orquestra IA e quota; validadores determinísticos (`validateWriting`, `ApproachGuardService`, score ponderado, matriz de diagnóstico) são funções puras no domínio, chamadas pelo gateway após geração. Isto mantém NF-3 e a testabilidade.
8. **Toda a entidade nova ou extensão de entidade tem camada de persistência definida desde o início.** Cada entidade nova (FollowUpTask, Thread, ComplianceChecklist, ProgressSession, DailyRoutine) precisa de: schema em `domain`, tabela em `local-store`, interface `AppStore` + implementação `MemoryStore`, migração Supabase + RLS, e mapeamento de sync/outbox. O plano de implementação deve listar esta matriz por entidade.

---

## 6. Domínio de dados — entidades novas ou estendidas

NOTA: `StoryBankItem` já existe (entities/story.ts) — só precisa de extensão. `Contact` já existe (entities/contact.ts) — só precisa de extensão. `PostEngagement` já existe (entities/engagement.ts) — só precisa de extensão. Sinalizadas como "extensão" abaixo.

```
Contact (extensão do schema existente em entities/contact.ts)
  + tier: 1 | 2 | 3
  + connectionPhase: observing | commenting | connect_requested | connected | relationship
  + lastDMAt: datetime | null
  + commentActivityStartedAt: datetime | null    // para a guarda das 2 semanas (RF-4.2)
  + linkedinSsiRelevance: opcional

FollowUpTask (nova entidade)
  + contactId
  + dueAt
  + type: visit_profile | strategic_comment | dm_value | reengage
  + status: pending | done | skipped

Thread (nova entidade)
  + contactId
  + status: observing | active | momentum_active | dormant
  + lastInteractionSummary
  + nextAngle: texto livre

PostEngagement (extensão do schema existente em entities/engagement.ts)
  + saves: number
  + longComments: number          // comentários com 15+ palavras (para o score ponderado)
  + repliedWithin90min: boolean

ComplianceChecklist (nova entidade)
  + standard: ISO27001 | PCI_DSS | Lei23_11 | LGPD_GDPR
  + items: [{ clause, status: conforme|nao_conforme_maior|nao_conforme_menor|nao_aplicavel, evidence, action, deadline, owner }]
  + overallClassification: conforme | parcialmente_conforme | nao_conforme

StoryBankItem (extensão do schema existente em entities/story.ts)
  + usableInTags: string[]            // ex.: ["eficiência", "tecnologia", "liderança operacional"]
  + sensitivityLevel: 0 | 1 | 2       // em vez de sensitive: boolean — nível de referência ao empregador

ProgressSession (nova entidade, Fase D)
  + date
  + ssiSnapshot: { total, establishBrand, findPeople, engageInsights, buildRelationships }
  + sprintsStatus
  + activeThreadsSummary
  + nextSteps: string[]

DailyRoutine (nova entidade, baixa prioridade — só se sobrar tempo)
  + date
  + blocks completed: warmUp, tier1Comments, replyToComments, dmValue, weekendInvites, weeklyAudit
```

**Versões que precisam de bump (transversal):**
- `GATE_VERSION` 0.1.0 → 0.2.0 (novos checks: travessões, título maiúsculas, transições, HCTA, CTA específico corrigido)
- `MATURITY_VERSION` 0.2.0 → 0.3.0 (se houver novos critérios ou alteração na taxonomia de hooks)
- `AUDIT_VERSION` — **novo campo** a adicionar ao `ProfileAudit` para evitar que mudanças no scoring quebrem snapshots históricos
- `SCHEMA_VERSION` 4 → 5 (local-store, com novas tabelas)

---

## 7. Requisitos funcionais

### 7.1 Writing Rules (módulo transversal — pré-requisito de tudo o resto)

**RF-1.1** Consolidar `writingRules` como config tipada única em `packages/domain`, integrando com o módulo existente `gate/cliches.ts` (FORBIDDEN_CLICHES) — não duplicar. Inclui:
- Lista de palavras/expressões banidas (robusto, holístico, transformador, ecossistema, sinergias, mergulhar em, desvendar, no cenário atual, cada vez mais, nos dias de hoje, no mundo atual, vale ressaltar, é importante destacar, sem dúvida, certamente, absolutamente, com certeza).
- Lista de transições/ganchos proibidos ("não esperava o que aconteceu a seguir", "aprendi nesse momento algo que uso até hoje", "a verdade é que", "foi aí que percebi", "essa experiência me ensinou", "o que poucos percebem é", "isso mudou tudo", "exatamente isso", "é exactamente isso").
- Regra de pontuação: travessões proibidos (detetar `—` U+2014, `–` U+2013, e `- ` no início de linha).
- Regra de título: nunca title case / maiúscula em cada palavra.
- Regra de ritmo: sem heurística automática de "variar frases" — o validador pode sinalizar dois parágrafos consecutivos de comprimento quase idêntico como aviso, não como bloqueio.
- Regras específicas por tipo de output: `post`, `comment`, `dm`, `article`. Comentários não podem abrir com fórmulas de agradecimento nem com as entradas proibidas listadas nos documentos de networking.
- A lista de clichés existente em `cliches.ts` é unificada neste módulo — o ficheiro passa a ser o repositório central.

**RF-1.2** Criar `validateWriting(text, outputType)` como **função pura em `packages/domain`** (não no ai-gateway — ver princípio 7):
- Corre depois de qualquer geração de texto.
- Devolve `{violations: {position, message, blocking: boolean}[]}` com posição no texto (para highlight na UI).
- Se houver violação bloqueante (palavra banida, travessão, transição proibida), a operação de geração no ai-gateway deve regenerar automaticamente com essa violação injetada como feedback no prompt, **até N tentativas** (N = 2, configurável), e só depois expor ao utilizador se persistir.
- Cada regeneração conta para a quota normal (é uma chamada completa ao modelo). Com MockProvider (demo sem chave), a regeneração é determinística e não consome quota.

**RF-1.3** Editor de rascunho na UI aplica `validateWriting` em tempo real (debounce), sublinhando o trecho problemático — não apenas um aviso genérico.

---

### 7.2 Ghostwriting

**RF-2.1** Catálogo de hooks tipado, 5 categorias (extensão dos 4 tipos existentes no `hooks.ts`): contradição chocante, número + promessa, afirmação polarizante, pergunta que corta, **abertura de história** (mantida da taxonomia existente porque o gate já a reconhece e a maturidade conta "3 of 4" com ela). Cada operação de geração de post escolhe (ou o utilizador escolhe) uma categoria antes de gerar, e o prompt injeta exemplos dessa categoria específica — não a lista inteira.
- Impacto transversal: `HOOK_STRUCTURES` ↔ `hook_diversity_3_of_4` (se passarmos a 5 tipos, o critério de maturidade pode ser renomeado para `hook_diversity_3_plus` ou manter-se como "3 de 4" — **decisão a tomar**).

**RF-2.2** Estrutura narrativa 3 atos como contrato de geração: Situação → Conflito/Decisão (primeira pessoa, nunca "nós") → Resultado/Lição com número quando disponível. O validador confirma que existem os 3 blocos antes de aceitar o output como "pronto a rever". A estrutura `ContentItem.structure` (hook/development/conclusion) já existe — o validador usa-a.

**RF-2.3** Checklist de validação final (equivalente à Fase 8 do `ghostwriter (1).md`), como gate automático antes de marcar um post como "pronto":
hook nos 3s, estrutura 3 atos, ≥2 keywords SEO naturais, CTA com pergunta aberta e específica (não genérica tipo "o que achas?" **— atualmente o gate ACEITA "o que achas", violando os docs**), máximo 5 hashtags, sem menção ao HCTA nem dados sensíveis, sem clichês/travessões, título em frase normal, sem transições proibidas, máximo 2 parágrafos de insight final (nunca 3 máximas empilhadas).
- **Correção necessária no `gate.ts`:** `isCtaSpecific` deve REMOVER "o que achas" / "o que acha" dos questionOpeners aceites.

**RF-2.4** Motor 1-para-7: dada uma ideia/história crua, gerar os 7 formatos descritos (texto direto, opinião operacional, checklist PDF, framework PDF, storytelling, opinião contrária, engajamento rápido) como operação encadeada única, devolvendo os 7 rascunhos associados à mesma ideia-fonte. **Nota de custo:** cada formato é uma chamada separada ao modelo — 7 chamadas por execução, com consumo de quota correspondente.

**RF-2.5** Banco de histórias e métricas (`StoryBankItem` — entidade EXISTENTE, só extensão): adicionar campo `usableInTags: string[]` para que o gerador sugira automaticamente qual história/métrica encaixa no tema pedido, em vez de o utilizador ter de se lembrar. Substituir `sensitive: boolean` por `sensitivityLevel: 0|1|2` (nível de referência ao empregador permitido).

**RF-2.6** Pós-processador de substituição de risco: se o rascunho gerado nomear o HCTA diretamente, substituir automaticamente pelo nível de referência apropriado ao tipo de post (nível 0/1/2), conforme a matriz da secção 7.5, e assinalar a substituição ao utilizador. **Decisão:** esta substituição deve ser **bloqueante** (não publica sem substituir) e não apenas um aviso — os documentos de origem tratam-na como regra rígida para conteúdo público. Para o perfil LinkedIn (onde o cargo atual pode aparecer), o gate permite com nível 0/1 conforme configurado nas definições de redação.

**RF-2.7** Validação de comprimento por formato (post 150-300 palavras, carrossel 6-8 slides, artigo 600-900 palavras) como aviso não bloqueante.

---

### 7.3 Analytics & Engagement

**RF-3.1** Score ponderado por post, com pesos fixos: salvamento = 5×, comentário com 15+ palavras = 12-15× (mapear para `longComments`), resposta a comentários em ≤90min = ×2.3, curtida simples = 1× (base). Expor este score como métrica principal do dashboard, não os valores brutos isolados.
- **Dados necessários:** extensão de `PostEngagement` com `saves`, `longComments`, `repliedWithin90min` (input manual, coerente com a decisão de engagement autorreportado).

**RF-3.2** Matriz de diagnóstico determinística (sem chamada a modelo) que, a partir dos números de um post, devolve um badge/recomendação:
- alcance alto + poucos comentários → "hook funcionou, CTA fraco — revê a pergunta final";
- comentários altos + alcance baixo → "hook fraco nas 2 primeiras linhas";
- saves altos → "conteúdo save-worthy, reforça este formato";
- perfil views alto sem correspondência em engagement → "posicionamento legível, distribuição de conteúdo fraca".

**RF-3.3** SSI com os 4 componentes (Establish Professional Brand, Find the Right People, Engage with Insights, Build Relationships), metas por componente (Build Relationships é o gap crítico a monitorizar), e alerta automático se um componente estagnar por 2 leituras consecutivas.
- **Mudança de schema:** `selfReportedSSI: number|null` → `ssiComponents: {establishBrand, findPeople, engageInsights, buildRelationships}` (4 números 0-100). O Onboarding passa a pedir 4 inputs. O histórico de snapshots já existente em `listMaturitySnapshots` permite detetar estagnação.

**RF-3.4** Operação `audit_3_posts`: analisa os 3 posts mais recentes e devolve (a) desvio de Topic DNA, se houver, (b) resultado do Hook Test, (c) resultado do CTA Test, (d) bloqueador de crescimento nº1, (e) formato a reforçar, (f) um hábito a eliminar.
- **Híbrido:** Hook Test e CTA Test são determinísticos (reutilizam `hasValidHook` e `isCtaSpecific` corrigido). Topic DNA é a única parte que precisa de IA (`analyze_topic_dna`).

**RF-3.5** Motor de alertas: cadência baixa (sem post há 7+ dias), ausência de comentário estratégico (5+ dias), janela de 90 minutos ignorada em posts com comentários pendentes, SSI "Build Relationships" estagnado (2+ semanas).

**RF-3.6** Geração de ficheiro de progresso de sessão (estrutura já definida nos documentos), com o SSI, threads ativas, sprints e próximos passos — para dar continuidade entre sessões de trabalho sem depender de memória do utilizador.

---

### 7.4 Networking & Interview

**RF-4.1** Extensão de `Contact` com `tier`, `connectionPhase`, `lastDMAt`, `commentActivityStartedAt` (ver secção 6). O campo `priority` existente (standard/high/critical) mantém-se separado — alimenta o critério de maturidade `high_priority_contact_active`. O `tier` é um eixo independente que define a estratégia de abordagem. Mapeamento de referência: tier1 ↔ critical, tier2 ↔ high, tier3 ↔ standard (documentado, não imposto no schema).

**RF-4.2** `ApproachGuardService`: bloqueia a geração de um convite de conexão a um contacto Tier 1/2 antes de existirem pelo menos 2 semanas de atividade de comentário registada nesse contacto. A "atividade de comentário" é registada através do campo `commentActivityStartedAt` no `Contact` (preenchido na primeira interação documentada). Aplica a regra "Parasitagem Ética" como restrição de sistema, não como sugestão.

**RF-4.3** Geradores de mensagem, 4 variantes: conexão fria (Tier 2), follow-up pós-comentário aprovado, DM das 48h pós-conexão, mensagem de conversão (like/comentário → DM). Cada geração passa por `validateWriting` com o perfil `dm`. Novas operações no `ai-gateway` com prompts versionados e quota.

**RF-4.4** `generateStrategicComment(postType)`: ângulo do comentário varia por tipo de post (técnico, motivacional, dados/pesquisa, polémico, inglês), seguindo a tabela de ângulos dos documentos. Aplica as regras de humanização de comentário (sem estrutura fixa de 3 partes, sem citação isolada com aspas, sem máximas lapidadas, tamanho variável). Nova operação no `ai-gateway`.

**RF-4.5** `FollowUpTask` + Protocolo 48h: ao marcar um `Contact` como `connected`, criar automaticamente 3 tarefas escalonadas (visitar perfil em 0-4h, comentário estratégico em 4-24h, DM de valor em 24-48h). Nova entidade `FollowUpTask` + integração com o concierge.

**RF-4.6** Funil de DM: identificar engajadores Tier 2/3 num post publicado e sugerir a ação (responder em ≤90min se comentou; abrir DM se curtiu e é decisor).

**RF-4.7** Banco STAR: `careerMetrics` (30% OPEX, 68% incidentes, 99.9% uptime, 40+ profissionais, dashboard VBA 2h→10min), denylist de menção ao HCTA, e `upgradePowerVocab` (tabela fraco→forte tal como nos documentos de interview) disponíveis como catálogo para o reescritor de respostas STAR.

**RF-4.8** Simulador de entrevista (modo texto): persona de recrutador cético, pressiona por números quando a resposta é vaga, pontua 1-10, identifica o gap, devolve versão reescrita em STAR. Nova operação no `ai-gateway` (multi-turn — a app não tem nada disto).

**RF-4.9** `generateExecBrief`: gera estrutura de apresentação executiva (situação atual em 1 frase com estado verde/amarelo/vermelho, risco principal em linguagem de negócio, o que foi feito, pedido de decisão específico) e aplica a tabela de tradução técnico→executivo.

---

### 7.5 Perfil, Compliance e Orquestração

**RF-5.1** Regra de referência ao empregador, 3 níveis, como validação obrigatória no `gate.ts`:
- Nível 0 — sem menção ("em contexto operacional angolano");
- Nível 1 — setor ("no setor hoteleiro de luxo em Angola");
- Nível 2 — escopo ("numa operação crítica com exposição pública em Luanda").
Nenhum conteúdo destinado a publicação pública pode conter o nome "HCTA" — isto é **bloqueante**, não um aviso. O `GateInput` ganha um campo `employerReferenceLevel` para esta validação (além das `redactionRules` existentes). O perfil LinkedIn (público) pode usar nível 0/1 conforme configurado nas definições de redação.

**RF-5.2** `auditProfile` (extensão da função existente em `content-engine/src/audit.ts`): aplica a fórmula de headline `[Cargo/Competência] | [Especialidade] | [Resultado/Valor] | [Certificação]`, verifica presença de keywords por tier (Tier 1 alta procura, Tier 2 diferenciação, Tier 3 geolocalização), avalia a secção "Sobre" pelos 5 passos definidos, e devolve um relatório estruturado (Diagnóstico → Ação Imediata → Meta Tangível).
- **Versão:** adicionar campo `auditVersion` ao `ProfileAudit` para evitar que mudanças no scoring quebrem a comparabilidade dos snapshots de maturidade.
- `completenessScore` mantém-se como métrica principal (0-100) para compatibilidade com os critérios `audit_completeness_70` e `audit_reaudit_85_90d`.

**RF-5.3** Classificador de intents no `concierge`: recebe o pedido em linguagem natural e roteia para a skill/operação certa (ghostwriter = `generate_content`, interview = `interview_simulation`, profile-auditor = `audit_profile`, networking = `generate_cold_connection`/etc., analytics = `audit_3_posts`, executive-reporting = `generate_exec_brief`, ou pedido misto que encadeia mais do que uma). **Híbrido:** mapa de palavras-chave determinístico + fallback IA. Se o pedido for ambíguo, faz uma única pergunta direta antes de executar — nunca assume.

**RF-5.4** Catálogo de checklists de compliance tipado (ISO 27001:2022 por cláusula, PCI-DSS v4.0, Lei 23/11 Angola, LGPD/GDPR) com motor de avaliação por requisito e classificação automática (conforme / parcialmente conforme / não conforme), gerando relatório no formato `SGSI-AUD-NNN` já definido nos documentos. A exportação do relatório (docx/pdf) fica para fase futura — nesta fase, o relatório é visualizado na UI e exportável como markdown/HTML.

**RF-5.5** Guardrails aplicados como regras de sistema, não como texto de prompt: nunca expor dados de hóspedes ou vulnerabilidades reais do HCTA; nunca prometer resultado garantido em processo seletivo; nunca enquadrar o Luciano como apresentando diretamente ao CFO/board (a formulação correta é "o que aprendi para estar preparado para esse nível de escrutínio").

---

### 7.6 Topic DNA & SSI Algorithm Intelligence (transversal — calibra 7.2 a 7.5)

Esta secção traduz `linkedin base knowlogg.md` em lógica de negócio. É a camada que explica por que as regras das outras skills existem, e deve alimentar as recomendações do `maturity/compute.ts` e do `concierge`, não só o auditor de perfil.

**RF-6.1** `analyze_topic_dna` (nova operação em `ai-gateway` + `auditProfile`): analisa os posts dos últimos 90 dias (ou o que houver disponível — funciona com dados parciais e melhora com o tempo) e mede consistência em 2-3 pilares temáticos. Os pilares são definidos por uma nova configuração opcional `topicPillars` no workspace, com fallback para as keywords de diferenciação da persona. Dispersão temática acima do limiar aciona alerta de "Silent Tanking" — o mesmo padrão de falha já descrito em RF-3.5, agora com base algorítmica explícita. Limiar inicial: 20% dos posts fora dos pilares nos últimos 90 dias (ajustável com dados reais).

**RF-6.2** SSI Multiplier Engine: catálogo tipado dos multiplicadores de impacto por ação — publicar carrossel PDF (6.6-7.0% engagement), comentário 15+ palavras (+80% visibilidade futura), DM a conexão (+90% visibilidade mútua), responder a comentário em ≤90min (+2.3× visualizações), visitar perfil (+60% visibilidade), save vs. curtida (5×), dwell time >61s (até 13×). Isto não é conteúdo estático de prompt — é uma tabela que a `ProfileAudit` e o `maturity_coaching` consultam para calcular impacto estimado de cada ação sugerida.

**RF-6.3** Recomendações do Pilar IV (Build Relationships) priorizadas por impacto: 2-3 DMs/semana, comentário 15+ palavras/dia, resposta a comentários ≤90min, visitar 3-5 perfis-alvo/semana. Isto formaliza o gap crítico já identificado no estado base do Sindicato de Carreira (Build Relationships historicamente abaixo da média do setor) como motor de recomendação ativo, não como nota estática.

**RF-6.4** Classificador alcance vs. engajamento por conteúdo: novo campo `formatGoal: reach | engagement` no `ContentItem`. Imagens e vídeo curto (30-90s) tipicamente otimizam alcance; carrosséis PDF e texto longo (300-400 palavras) otimizam engajamento. O gerador de calendário (RF-6.8) usa este campo para equilibrar o mix.

**RF-6.5** `formatDiversity` (já existente em `maturity/compute.ts`) passa a ponderar carrosséis PDF mais que outros formatos para o score de engajamento, refletindo o peso real do algoritmo descrito na fonte.

**RF-6.6** Alerta de inconsistência de presença: ausência de publicação superior a 7 dias reinicia, segundo a fonte, o mapeamento de autoridade do algoritmo — isto já está coberto operacionalmente por RF-3.5, mas aqui ganha a justificação algorítmica a mostrar ao utilizador ("uma pausa longa não é neutra, o algoritmo trata como reset").

**RF-6.7** Framework C.A.R.E. como 4 dimensões de auditoria do perfil (Competência, Autenticidade, Confiabilidade, Empatia), sub-componente novo dentro de `ProfileAudit` (RF-5.2) — autoridade demonstrada por análise e julgamento em ação, não por declaração de cargo.

**RF-6.8** Gerador de calendário (`generate_calendar`) aplica o mix de conteúdo recomendado de 2:1 (2 posts de carreira pessoal para 1 post de autoridade executiva pura), com meta de replicar as condições do post outlier de referência (maior alcance/engajamento já registado) pelo menos uma vez por semana.

**Ideias de interface específicas desta camada:**
- Topic DNA Dashboard: pilares temáticos como círculos com % de consistência a 90 dias e alerta de dispersão.
- SSI Scoreboard: 4 barras (Pilar I-IV), Pilar IV sempre destacado como crítico, com ação recomendada por barra.
- "Recomendação do dia" focada no Pilar IV — ex.: "Faltam 40 min para os 90 no comentário de [pessoa]".
- Cronómetro de resposta a comentários com alerta aos 90 minutos.
- Calculadora de impacto: estimativa de ganho de alcance por ação, usando os multiplicadores de RF-6.2.
- Gráfico de mix de conteúdo 2:1 com sugestão de ajuste quando desequilibrado.

---

## 8. Requisitos não funcionais

- **NF-1** Nenhuma chave de API no cliente. Todas as chamadas a modelo passam pelo `ai-gateway`.
- **NF-2** Nenhum scraping do LinkedIn, em nenhuma funcionalidade. Dados de analytics entram por input direto do utilizador nesta fase (upload de xlsx fica para fase futura).
- **NF-3** Todas as operações determinísticas (score ponderado, SSI, matriz de diagnóstico, classificação de compliance, `validateWriting`, `ApproachGuardService`) devem funcionar sem chamada a modelo de IA — só a geração de texto livre e a simulação de entrevista dependem de IA. A lógica determinística vive em `packages/domain` ou `content-engine`, não no `ai-gateway`.
- **NF-4** Dados sensíveis (nomes de hóspedes, vulnerabilidades operacionais reais do HCTA) nunca são persistidos em texto livre sem passar pela validação de sensibilidade — se o utilizador colar algo assim num campo de rascunho, o validador assinala antes de guardar.
- **NF-5** Cobertura de testes obrigatória para: `validateWriting`, `ApproachGuardService`, cálculo de score ponderado, matriz de diagnóstico, classificador de compliance. Estas são as peças que substituem julgamento humano por regra — têm de estar corretas. Padrão: um teste por critério (seguindo o TDD existente no repo).
- **NF-6** Cada nova entidade tem: schema Zod no domain, tabela no local-store, interface AppStore + implementação MemoryStore, migração Supabase + RLS + teste pgTAP, e mapeamento de sync/outbox. A matriz de persistência consta do plano de implementação.

---

## 9. Roadmap faseado

### Fase A — Fundação (S–M)
- RF-1.1, RF-1.2, RF-1.3 (writing rules + validador) — consolidar com `cliches.ts` existente
- RF-4.1 (extensão Contact com tier, connectionPhase, lastDMAt, commentActivityStartedAt)
- RF-5.1 (referência ao empregador no gate — blocking)
- RF-2.1, RF-2.2 (catálogo de hooks com 5 categorias + estrutura 3 atos)
- **Correção:** `isCtaSpecific` — remover "o que achas" dos openers aceites
- **Bump:** `GATE_VERSION` → 0.2.0, `SCHEMA_VERSION` → 5
- **Persistência:** domain (Contact extension), local-store (Contact migration), AppStore/MemoryStore, Supabase migration + RLS da extensão

**Critério de aceitação da Fase A:** nenhum texto gerado pela app passa pelo `gate.ts` contendo palavra banida, travessão, transição proibida ou menção direta ao HCTA em conteúdo público. O CTA "o que achas?" é rejeitado. Testado com casos de violação propositados.

### Fase B — Geração (M)
- RF-4.2, RF-4.3, RF-4.4 (guarda de aproximação + geradores de mensagem + comentário estratégico)
- RF-3.1, RF-3.2 (score ponderado + matriz de diagnóstico) — extensão de PostEngagement + `longComments`/`saves`/`repliedWithin90min`
- RF-2.3, RF-2.6 (checklist final + substituição de risco automática)
- **Novas operações no ai-gateway:** `generate_cold_connection`, `generate_follow_up`, `generate_post_connect_dm`, `generate_dm_conversion`, `generate_strategic_comment` — prompts versionados + testes
- **Persistência:** domain (PostEngagement extension, FollowUpTask nova), local-store, AppStore/MemoryStore, Supabase + RLS

**Critério de aceitação da Fase B:** dado um post publicado com métricas reais, a app devolve o diagnóstico correto (validado contra os exemplos dos documentos de origem) sem intervenção manual.

### Fase C — Diferenciação (M)
- RF-3.3, RF-3.4, RF-3.5 (SSI 4 componentes + auditoria 3 posts + alertas)
- RF-4.7, RF-4.8 (banco STAR + simulador de entrevista)
- RF-5.3 (classificador de intents no concierge — híbrido)
- RF-6.1, RF-6.2, RF-6.3 (Topic DNA score + SSI Multiplier Engine + recomendações Pilar IV)
- **Nova operação no ai-gateway:** `analyze_topic_dna`, `interview_simulation`
- **Mudança de schema:** SSI de 1 número → 4 componentes (onboarding + maturidade)
- **Bump:** `MATURITY_VERSION` → 0.3.0 (se houver novos critérios), `AUDIT_VERSION` novo campo
- **Persistência:** domain (compliance checklists, thread), local-store, AppStore/MemoryStore, Supabase + RLS

**Critério de aceitação da Fase C:** o utilizador consegue pedir, em linguagem natural, "audita os meus últimos 3 posts" ou "simula uma entrevista para CSO" e recebe o output estruturado sem escolher manualmente qual skill ativar. A auditoria de perfil já mostra o Topic DNA score e a recomendação do dia calculada pelo SSI Multiplier Engine.

### Fase D — Escala (M–L)
- RF-5.4 (compliance checklists + relatório SGSI — export markdown/HTML nesta fase)
- RF-2.4 (motor 1-para-7 — 7 chamadas por execução, quota a considerar)
- RF-4.5, RF-4.6 (FollowUpTask + Protocolo 48h + funil de DM)
- RF-3.6 (ficheiro de progresso de sessão)
- RF-6.4, RF-6.5, RF-6.6, RF-6.7, RF-6.8 (classificador reach/engagement, peso de carrosséis na maturidade, alerta de reset de autoridade, C.A.R.E. no auditor de perfil, gerador de calendário com mix 2:1)
- DailyRoutine (baixa prioridade — só se sobrar tempo depois do resto)
- **Persistência:** domain (ProgressSession, ComplianceChecklist, DailyRoutine, Thread), local-store, AppStore/MemoryStore, Supabase + RLS

**Critério de aceitação da Fase D:** um contacto marcado como `connected` gera sozinho as 3 tarefas do Protocolo 48h, sem o utilizador ter de se lembrar de o fazer.

---

## 10. Riscos e perguntas em aberto

- **Confirmar com o Luciano:** a substituição automática de menções ao HCTA (RF-2.6) deve bloquear a publicação ou só assinalar e deixar o utilizador decidir? RESOLVIDO na v1.2: **bloqueante** para conteúdo público; perfil LinkedIn permite nível 0/1 conforme configurado.
- **Dados de analytics:** confirmar o formato exato dos ficheiros `.xlsx` que o Luciano exporta do LinkedIn, para que o parser de upload (RF-3.1) tenha um contrato real, não hipotético. RESOLVIDO na v1.2: **upload de xlsx adiado para fase futura** — nesta fase o input é manual.
- **Fallback determinístico da matriz de diagnóstico (RF-3.2):** os documentos descrevem 4 padrões. Perguntar se há mais padrões observados na prática que não estão documentados, antes de fechar a lista como exaustiva. → PERGUNTA EM ABERTO.
- **Simulador de entrevista (RF-4.8):** confirmar se é suficiente em modo texto ou se há expectativa de voz — impacta esforço significativamente. → PERGUNTA EM ABERTO.
- **Ficheiros v2.0 duplicados:** confirmar que podem ser arquivados sem perda, depois de a extração desta fase estar concluída. → Decisão: arquivar em `SKILL_REFERENCE/_archive/` após a extração.
- **Limiar de dispersão do Topic DNA (RF-6.1):** a fonte não dá um número exato para "quantos posts fora dos pilares" disparam o alerta de Silent Tanking. Definir limiar inicial de 20% dos posts dos últimos 90 dias e ajustar com dados reais, ou perguntar ao Luciano se prefere calibrar isto manualmente na primeira iteração. → DECISÃO: 20% como limiar inicial, ajustável por configuração.
- **Post outlier de referência (RF-6.8):** confirmar qual é o post outlier atual a replicar como meta semanal — o valor citado nos documentos (4.489 impressões / 42 engajamentos) pode já estar desatualizado. → PERGUNTA EM ABERTO.
- **Taxonomia de hooks (RF-2.1):** o gate atual tem 4 tipos (contradiction, number_result, story_open, question_challenge). O PRD propõe 5 (adicionar afirmação polarizante, manter story_open). O critério de maturidade `hook_diversity_3_of_4` precisa de ser renomeado para `hook_diversity_3_plus`? → DECISÃO: manter `hook_diversity_3_of_4` (o nome refere "3 de 4" como limiar mínimo, não exclui tipos extra — o compute.ts lê `hookTypes.size >= 3`, funciona com 4 ou 5 tipos). Apenas atualizar as mensagens e o docs spec.
- **Novos critérios de maturidade:** o PRD v1.2 não introduz novos critérios na Escala Ghost (thread_momentum_active, outreach_active). Estes podem ser adicionados em versão futura. A extensão de Contact (tier, phase) já alimenta o critério existente `high_priority_contact_active`. → PERGUNTA EM ABERTO: quererias adicionar critérios novos já nesta fase?
- **validateWriting localização:** RESOLVIDO na v1.2 — função pura em `packages/domain`, regeneração orquestrada pelo `ai-gateway`.

---

## 11. Matriz de persistência por entidade (para o plano de implementação)

| Entidade | Tipo | Domain | local-store | AppStore | MemoryStore | Supabase | Sync |
|---|---|---|---|---|---|---|---|
| Contact | extensão | ✅ (existe) | ✅ (estender schema) | ✅ (existe, estender) | ✅ (existe, estender) | ✅ (migration) | ✅ (outbox) |
| PostEngagement | extensão | ✅ (existe) | ✅ (estender) | ✅ (existe, estender) | ✅ (existe, estender) | ✅ (migration) | ✅ (outbox) |
| StoryBankItem | extensão | ✅ (existe) | ✅ (estender) | ✅ (existe, estender) | ✅ (existe, estender) | ✅ (migration) | ✅ (outbox) |
| FollowUpTask | nova | novo schema | nova tabela | novos métodos | novo Map | migration + RLS | outbox |
| Thread | nova | novo schema | nova tabela | novos métodos | novo Map | migration + RLS | outbox |
| ComplianceChecklist | nova | novo schema | nova tabela | novos métodos | novo Map | migration + RLS | outbox |
| ProgressSession | nova (Fase D) | novo schema | nova tabela | novos métodos | novo Map | migration + RLS | outbox |
| DailyRoutine | nova (baixa) | novo schema | nova tabela | novos métodos | novo Map | migration + RLS | outbox |

---

## 12. Operações do ai-gateway — novas vs. existentes

| Operação | Fase | Tipo | Input | Output | Prompt versionado |
|---|---|---|---|---|---|
| `audit_profile` | ✅ existe | AI | profile | audit | ✅ 1.0.0 |
| `generate_content` | ✅ existe | AI | topic, story, keywords | draft | ✅ 1.0.0 |
| `suggest_story` | ✅ existe | AI | stories, topic | storyId | ✅ 1.0.0 |
| `generate_calendar` | ✅ existe | AI | keywords, stories, weekKey | entries | ✅ 1.0.0 |
| `concierge_package` | ✅ existe | AI | profile, goals | package | ✅ 1.0.0 |
| `maturity_coaching` | ✅ existe | AI | level, criteriaMet, criteriaMissing | recommendations | ✅ 1.1.0 |
| `validateWriting` | **nova** | **determinística** | text, outputType | violations | N/A (domain puro) |
| `generate_cold_connection` | Fase B | AI | contact, topic, insight | message | novo |
| `generate_follow_up` | Fase B | AI | contact, context | message | novo |
| `generate_post_connect_dm` | Fase B | AI | contact, profile | message | novo |
| `generate_dm_conversion` | Fase B | AI | contact, trigger | message | novo |
| `generate_strategic_comment` | Fase B | AI | postText, postType, contact | comment | novo |
| `analyze_topic_dna` | Fase C | AI | posts[], pillars | score + alert | novo |
| `interview_simulation` | Fase C | AI | role, questions | multi-turn | novo |
| `generate_exec_brief` | Fase C | AI | risks[] | execBrief | novo |
| `upgrade_power_vocab` | Fase C | AI | text | rewritten text | novo |
| `rewrite_profile_section` | Fase C | AI | section, profile | rewritten | novo |
| `audit_3_posts` | Fase C | **híbrido** | posts[] | report | novo (só parte IA) |
| `route_request` | Fase C | **híbrido** | text | route | novo (fallback IA) |

---

## 13. Instrução final ao agente

Com base neste PRD v1.2:

1. Produz um plano de implementação completo, fase a fase, com lista de ficheiros a criar/alterar por RF, contratos de dados exatos (tipos, assinaturas de função), e plano de testes por peça determinística listada na secção 9.
2. Para cada fase, inclui um critério de "pronto" verificável — não "parece funcionar", mas um teste ou conjunto de casos que prova a aceitação.
3. Sinaliza, antes de começar a Fase A, qualquer pergunta da secção 10 que bloqueie decisões de design (não avances com suposição própria nesses pontos — pergunta).
4. Não implementes nada nesta primeira resposta. Entrega só o plano, para revisão e aprovação por fase.