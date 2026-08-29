# Fase 6 (revista) — Ghost Profile LinkedIn

**Versão 2 — atualizada com achados confirmados na auditoria de código de
29/08/2026** (não só hipóteses de captura de ecrã). Substitui a linha vaga
que o agente deixou no `progress-log.md` ("Edge-to-edge: ligar ai-gateway +
LinkedIn real + concorrência/paralelismo e escala") por blocos com tarefas
concretas. Ordem de execução: 6.0 → 6.1 → 6.2 → 6.3 → 6.4.
"Concorrência/paralelismo e escala" sai do escopo — o PRD descreve uso
individual, não um SaaS multiutilizador competindo por recursos; se algo
disso for necessário, é apenas garantir quota por conta, que já existe
desde a Fase 3.

## Bloco 6.0 — Higiene de repositório (bloqueante, fazer primeiro)

Continua sem existir pasta `.git` no projeto. Nada está versionado.

- **T6.0.1:** Inicializar o git.
- **T6.0.2:** Aplicar a skill `git-guardrails-claude-code` antes do primeiro
  commit, para bloquear `push --force`, `reset --hard`, `clean -f` e
  `branch -D` por hook, não por disciplina manual.
- **T6.0.3:** Aplicar a skill `setup-pre-commit` (Husky + lint-staged +
  typecheck + testes no commit), já que hoje nada impede um commit com
  lint ou teste a falhar.
- **T6.0.4:** Confirmar que `apikey.txt`, `Application credentials_linkedin.txt`,
  `.env` e `mcp supbase.txt` nunca entram no primeiro commit (o `.gitignore`
  já cobre os três primeiros; `mcp supbase.txt` não tem só URL pública, mas
  vale confirmar antes de comitar).
- **T6.0.5:** Só depois disto, dar push e deixar a CI correr pela primeira
  vez de verdade (resolve pgTAP e build Tauri Windows, nunca executados
  localmente por falta de Docker/Rust).

## Bloco 6.1 — Corrigir os bugs confirmados na fonte (bloqueante)

Os três itens abaixo já não são hipótese, foram confirmados lendo o código
em `packages/content-engine/src/generate.ts` e `apps/desktop/src/lib/store.ts`.

- **T6.1.1 (era T6.1.2 — revisto):** ~~Localizar origem de "eficinete"~~ —
  descartado. Confirmado que é texto digitado manualmente no campo de
  título da história durante o teste (`OnboardingPage.tsx`, input de texto
  livre, sem geração automática). Não é bug de código, não precisa correção.
- **T6.1.2 (novo, era a causa raiz por trás do T6.1.2 antigo):** Em
  `apps/desktop/src/lib/store.ts`, método `createWorkspace` (linha ~127), o
  campo "Objetivos (público-alvo)" é partido por vírgula para virar
  `KeywordProfile.priorityKeywords`. Uma frase sem vírgulas vira um array
  de um elemento, cai no fallback, e completa com `"crescimento"` e
  `"aprendizagem"` fixos — causa confirmada da frase inteira de objetivos e
  da palavra "crescimento" aparecerem como keywords no post e no calendário.
  Corrigir: parar de derivar `KeywordProfile` do texto livre de objetivos;
  usar o campo de keywords que o Bloco 6.2 (T6.2.3) vai expor.
- **T6.1.3 (era T6.1.3 — confirmado, não só suspeita):** Em
  `packages/content-engine/src/generate.ts` (linha ~136), o `body` do
  `ContentItem` só concatena hook, desenvolvimento e conclusão; `cta` e
  `hashtags` ficam em campos à parte. O gate valida os dois campos
  corretamente contra o objeto completo, mas `OnboardingPage.tsx` (linha
  ~98), `DashboardPage.tsx` (linha ~80) e `ConciergePage.tsx` (linha ~142)
  só renderizam `item.body`. Corrigir incluindo `cta` e `hashtags` no
  `body` final, ou renderizando os três campos separadamente nas três telas.
- **T6.1.4 (novo):** Em `packages/content-engine/src/generate.ts` (linha
  ~141), `ContentItem.source` grava sempre `"ai_generated"`, mesmo o
  próprio comentário do ficheiro dizendo que este é o motor OFFLINE sem IA
  (Fase 1). Corrigir para um valor distinto (ex. `"template_offline"`) até
  o T6.4.1 ligar o `ai-gateway` real.
- **T6.1.5:** Expor visivelmente, em Dashboard, Onboarding e Concierge, se
  o rascunho veio do gerador offline ou do `ai-gateway` real — depende de
  T6.1.4 existir primeiro para ter o dado certo a mostrar.

## Bloco 6.2 — Configurações e perfil da conta

- **T6.2.1:** Ecrã "Definições" na navegação principal, com nome da conta,
  persona, objetivos e tom de voz editáveis a qualquer momento (hoje só
  existem no onboarding e desaparecem depois).
- **T6.2.2:** Gestão contínua de `RedactionRule`: listar, adicionar, editar,
  remover termos protegidos e os seus substitutos.
- **T6.2.3:** Gestão de `KeywordProfile`: keywords prioritárias e de
  diferenciação, como campo próprio e explícito no onboarding ou em
  Definições — nunca mais derivado do texto livre de objetivos (ver T6.1.2).
- **T6.2.4:** Biblioteca de referência (`ReferenceDocument`): upload e
  listagem de guias, ainda ausente da UI apesar de estar no domínio desde
  a Fase 0.

## Bloco 6.3 — Estética e UX

- **T6.3.1:** Aplicar de facto o design system (Tailwind + shadcn/ui) já
  definido no PLR original — as capturas atuais não têm identidade visual
  nenhuma, é HTML sem estilo de marca.
- **T6.3.2 (confirmado por código):** `OnboardingPage.tsx` (linha ~209), o
  botão "Continuar" usa só `disabled:opacity-50` quando desativado, sem
  nenhuma mensagem a indicar o campo em falta. Corrigir com microcopy
  visível junto ao campo que falta preencher.
- **T6.3.3:** Revisão de responsividade — o ecrã de Contactos aparece
  cortado à direita, sinal de contentor sem largura máxima ou sem padding
  responsivo.
- **T6.3.4 (confirmado por código, não suposição):** `grep -rc "aria-\|role="`
  em todos os componentes de `apps/desktop/src` devolve zero. Não há nenhum
  atributo de acessibilidade em nenhuma tela. Corrigir prioritariamente nos
  badges de estado ("Gate: APPROVED") com `aria-live`, e depois em toda a
  navegação por teclado e contraste.
- **T6.3.5:** Consistência de estados vazios, de carregamento e de erro em
  todos os módulos. Hoje só Contactos tem microcopy de vazio ("Nenhum
  contacto ainda."); os outros módulos precisam do mesmo tratamento.

## Bloco 6.4 — Ligar IA e LinkedIn reais

Só depois dos blocos 6.0 a 6.3 fechados, para não construir por cima de
bugs de conteúdo, lacunas de produto e repositório sem versionamento.

- **T6.4.1:** Trocar o gerador offline pelo `ai-gateway` real com provedor
  configurado (já existe desde a Fase 3, falta ligar no fluxo de geração).
  Depende de T6.1.4 (rótulo `source` correto) para não confundir os dois
  tipos de rascunho.
- **T6.4.2:** Publicação real no LinkedIn via `createPost`, com confirmação
  explícita do utilizador antes de publicar (RF-05).

## Skills recomendadas por bloco

- **Bloco 6.0:** `git-guardrails-claude-code`, `setup-pre-commit`.
- **Bloco 6.1:** `tdd` (escrever primeiro o teste que falha para cada bug
  antes de corrigir), `code-review` (eixo Spec antes de qualquer commit).
- **Bloco 6.2/6.3:** `wayfinder` ou `to-tickets` para quebrar em tickets
  rastreáveis por sessão.

## Definition of Done deste conjunto

Cada tarefa segue o DoD do PLR original: schema/tratamento de erro quando
aplicável, teste associado, revisão de segurança quando tocar dados
sensíveis (RedactionRule, ReferenceDocument, KeywordProfile são dados de
conta e seguem o mesmo isolamento por `workspace_id` das outras entidades),
e atualização do `docs/progress-log.md` e do `README.md` (a tabela de fases
do README está desatualizada desde a Fase 0 e precisa de correção neste
bloco também).
