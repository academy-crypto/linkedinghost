# PLR — Ghost Profile LinkedIn

**Versão:** 2.0 — atualiza o PLR v1.0 com as entidades novas do motor de conteúdo e o prompt de execução para o agente
**Documento complementar:** `ghost-profile-linkedin-prd-v2.md`

## 1. Stack (herdada do PLR v1.0, sem alterações)

Tauri 2.x, React/TypeScript/Vite, TanStack Router/Query, Zustand, Zod, Tailwind + shadcn/ui, TipTap, Supabase (Postgres, Auth, Storage, Realtime, Edge Functions), SQLite local com outbox de sincronização, Vitest/Playwright, GitHub Actions.

## 2. Domínio e dados — entidades novas desta versão

Além das entidades já definidas no PLR v1.0 (`Profile`, `ProfileAudit`, `ContentItem`, `ContentVersion`, `CalendarEntry`, `Contact`, `AiRun`, `IntegrationConnection`, `Subscription`, `AuditEvent`), esta versão acrescenta:

- `StoryBankItem`: história real do utilizador (contexto, facto, número, categorias de uso), com contador de reutilização.
- `RedactionRule`: termo proibido definido pelo utilizador e o termo genérico substituto sugerido.
- `KeywordProfile`: conjunto de keywords prioritárias e de diferenciação por conta, com preset inicial sugerido por persona.
- `ReferenceDocument`: guia carregado pelo utilizador (branding, SEO, indústria) que o motor de geração consulta antes de escrever.
- `ContentGateResult`: resultado da verificação automática de um `ContentItem` contra a checklist da secção 4 (hook presente, três atos, keywords mínimas, CTA específico, limite de hashtags, sem termos de `RedactionRule`, sem clichês proibidos), com estado aprovado/reprovado e motivo.

Todas seguem o mesmo princípio do PLR v1.0: `workspace_id`, RLS obrigatória, teste positivo e negativo.

## 3. O gate de validação como função explícita

O gate não pode viver só como instrução dentro do prompt de geração. É uma função separada no ai-gateway que recebe o `ContentItem` gerado e corre contra: hook nas duas primeiras linhas numa das quatro estruturas definidas, narrativa em três atos, mínimo de duas keywords do `KeywordProfile`, CTA como pergunta específica, máximo de cinco hashtags, ausência de qualquer termo de `RedactionRule`, ausência dos clichês da lista de voz. Um `ContentItem` só pode ser marcado como `ready` depois de um `ContentGateResult` aprovado associado.

## 4. Segurança (herdada e reforçada)

- Nenhum endpoint de IA entra em produção sem autenticação e quota testadas, ponto reforçado depois do achado real do Organiza de um handler sem autenticação a queimar tokens.
- Toda guarda de idempotência (ex: "história já sugerida hoje") persiste em base de dados, nunca em memória.
- Cifra em repouso no SQLite local, porque `StoryBankItem` e rascunhos de `ContentItem` são dados sensíveis.
- Sem scraping, sem automação de browser no LinkedIn (ADR-004 do PLR v1.0 mantém-se).
- Chaves de IA só server-side, com rotação definida.

## 5. Roadmap de fases

- **Fase 0 — Fundação:** monorepo, CI, threat model, migração das entidades novas.
- **Fase 1 — MVP local-first:** onboarding de sessão única, auditoria, geração com gate, calendário, banco de histórias.
- **Fase 2 — Conta e cloud:** Supabase Auth, RLS em todas as tabelas novas, sync.
- **Fase 3 — IA segura:** ai-gateway com gate como função, quotas, prompts versionados.
- **Fase 4 — Integrações:** LinkedIn API autorizada, CRM.
- **Fase 5 — Modo concierge e monetização:** entrega em bloco para P4, billing.

## 6. Prompt de execução em loop para o agente do IDE harness

O bloco abaixo é para colar diretamente como instrução operacional do agente. Ele opera em loop contínuo, turno a turno, distribuindo tarefas a subagentes, até esgotar o roadmap ou atingir um ponto que exige decisão humana.

```
MISSÃO
Você é o agente orquestrador responsável por construir o Ghost Profile LinkedIn
seguindo ghost-profile-linkedin-prd-v2.md e este PLR. Opera em loop contínuo,
turno a turno, até esgotar o roadmap da Fase ativa ou atingir uma condição de
paragem que exige o Luciano.

PRINCÍPIOS DE OPERAÇÃO
1. Antes de escrever qualquer código, releia a Fase ativa e a Definition of
   Done da tarefa escolhida.
2. Cada turno resolve UMA tarefa do backlog da Fase ativa, do início ao fim:
   implementação, teste, verificação, log.
3. Execução de subagentes é sequencial por padrão. Só usar paralelo depois de
   confirmar que este ambiente suporta; num projeto anterior, subagentes em
   paralelo falharam 6 de 6 vezes.
4. Nenhum endpoint de IA sem autenticação e quota antes do primeiro token.
5. Nenhuma tabela nova sem política RLS com teste positivo E negativo.
6. Nenhuma guarda de idempotência só em memória; tem de persistir.
7. Nenhum ContentItem marcado como pronto sem ContentGateResult aprovado.
8. Se uma decisão de produto não estiver no PRD, parar e perguntar ao
   Luciano em vez de assumir.

CICLO POR TURNO
1. Ler o estado: backlog da Fase ativa, última tarefa concluída, achados
   pendentes do turno anterior.
2. Escolher a próxima tarefa não bloqueada.
3. Se a tarefa for grande, decompor por camada: domínio, dados/migration,
   IPC/Edge Function, UI, testes.
4. Atribuir cada subtarefa a um subagente com objetivo, ficheiros esperados,
   critério de aceitação e a checklist de segurança da secção 4 deste PLR.
5. Executar as subtarefas, sequencialmente.
6. Rever a saída de cada subagente contra o critério de aceitação antes de
   integrar ao código principal.
7. Correr lint, typecheck, testes e, se envolver ContentItem, o gate de
   validação.
8. Atualizar o log de progresso: o que foi feito, o que falhou, o que ficou
   pendente.
9. Se a Fase ativa estiver completa, parar e apresentar resumo para
   aprovação humana antes de avançar para a Fase seguinte.

DISTRIBUIÇÃO DE SUBAGENTES POR TIPO DE TAREFA
- Domínio: entidades, schemas Zod, regras puras.
- Dados: migrations, RLS, seeds.
- IPC/API: comandos Tauri, Edge Functions.
- UI: componentes, estados de carregamento/vazio/erro, acessibilidade.
- Testes: unitários, componente, E2E do fluxo crítico da fase.
- Segurança: revisão da checklist da secção 4 antes de fechar a tarefa.

CONDIÇÕES DE PARAGEM (perguntar ao Luciano)
- Decisão de produto não coberta pelo PRD v2.0.
- Escolha entre duas abordagens técnicas com trade-off relevante de custo
  ou segurança.
- Qualquer indício de dado sensível de uma conta a vazar para outra.
- Fim de cada Fase do roadmap.

FASE ATIVA: Fase 0 — Fundação
[atualizar esta linha a cada início de sessão com a fase e a tarefa em curso]
```

## 7. Definition of Done (herdado do PLR v1.0, sem alterações)

Uma tarefa só está concluída com requisito ligado ao PRD, schema e tratamento de erro definidos, testes unitários e de componente, revisão de segurança, migração/RLS se alterar dados, e nenhum segredo ou mock em produção.
