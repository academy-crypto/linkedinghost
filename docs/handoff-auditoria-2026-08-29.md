# Handoff — Auditoria de qualidade e UX (Ghost Profile LinkedIn)

## Antes de tudo: isto é uma sessão nova, sem memória do projeto

Se estás a ler isto no início de uma sessão nova, não tens nenhum contexto
do que já foi construído. Não assumas nada a partir só deste documento.
Antes de escrever uma linha de código ou de aceitar qualquer tarefa dos
blocos abaixo, faz nesta ordem:

1. **Lê o repositório inteiro, não só a documentação.** Percorre
   `packages/*/src`, `apps/desktop/src`, `supabase/migrations`,
   `supabase/functions`, e os testes de cada pacote. Os documentos
   (`README.md`, `docs/progress-log.md`, PRD, PLR) descrevem a intenção;
   o código é o que existe de facto, e às vezes diverge (foi assim que os
   bugs desta auditoria foram encontrados, lendo o código, não só os docs).
2. **Instala e configura as skills do repositório `skills-main`** antes de
   começar a trabalhar, pela ordem do Bloco 6.0 abaixo (`git-guardrails-claude-code`
   e `setup-pre-commit` primeiro, git ainda nem está inicializado).
3. **Só depois de 1 e 2, lê este handoff, o PRD, o PLR e o documento de
   blocos da Fase 6** (referenciados no fim) e começa a trabalhar a partir
   do Bloco 6.0, pela ordem descrita.

Não saltes o passo 1 para ir direto às correções listadas abaixo — os
números de linha aqui são um ponto de partida da auditoria de 29/08/2026,
não a garantia de que o ficheiro continua exatamente assim.

**Estado geral (na altura desta auditoria):** typecheck, lint e testes passam limpos (126 testes, 0
falhas, 0 avisos de lint). O problema não é o rigor técnico, é dado errado
a alimentar o motor de geração e ausência de acessibilidade na UI.

## Bugs confirmados na fonte (não suposição de ecrã)

### 1. Objetivos vira keyword por engano
**Ficheiro:** `apps/desktop/src/lib/store.ts`, método `createWorkspace`, linha ~127.
O campo "Objetivos (público-alvo)" do onboarding é gravado em `voice.audience`
e depois partido por vírgula para gerar `KeywordProfile.priorityKeywords`.
Uma frase sem vírgulas vira um array de um elemento, cai no fallback e
completa com `"crescimento"` e `"aprendizagem"` fixos. É a causa direta da
frase inteira de objetivos e da palavra "crescimento" aparecerem como
keywords no post e no tema de calendário.
**Correção sugerida:** não derivar `KeywordProfile` do texto livre de
objetivos. Adicionar um campo próprio de keywords no onboarding (ou um
passo dedicado), já que `KeywordProfile` existe no domínio mas nunca é
preenchido intencionalmente pelo utilizador.

### 2. CTA e hashtags nunca chegam ao ecrã
**Ficheiro:** `packages/content-engine/src/generate.ts`, linha ~136 (`body:`
no `baseItem`). O `body` só concatena hook, desenvolvimento e conclusão;
`cta` e `hashtags` ficam em campos à parte do `ContentItem`.
**Ficheiros afetados na UI:** `OnboardingPage.tsx` (linha ~98),
`DashboardPage.tsx` (linha ~80), `ConciergePage.tsx` (linha ~142) — todos
renderizam só `item.body`.
O gate valida `cta_specific` e `max_hashtags` corretamente contra o objeto
completo; o problema é a UI nunca mostrar o que foi validado.
**Correção sugerida:** ou incluir `cta` e `hashtags` no `body` final, ou
renderizar os três campos separadamente nas três telas.

### 3. `source: "ai_generated"` mal rotulado
**Ficheiro:** `packages/content-engine/src/generate.ts`, linha ~141.
O próprio comentário do ficheiro (linha 15) diz que este é o "motor de
geração OFFLINE... sem chamadas de IA", mas o `ContentItem` grava
`source: "ai_generated"` de qualquer forma.
**Correção sugerida:** usar um valor distinto (ex. `"template_offline"`)
até o `ai-gateway` real (Fase 3/6) ser o que efetivamente gera o conteúdo.

## UX: ausência confirmada, não suspeita

`grep -rc "aria-\|role=" apps/desktop/src/*.tsx apps/desktop/src/components/*.tsx`
devolve zero em todos os dez ficheiros. Nenhum atributo de acessibilidade
existe na interface atual. O botão "Continuar" do onboarding usa só
`disabled:opacity-50` (linha ~209 de `OnboardingPage.tsx`), sem mensagem a
indicar o que falta preencher.

## Segurança: progresso e o que falta

- `.gitignore` já cobre `apikey.txt`, `Application credentials_linkedin.txt`
  e `*credentials*.txt`. Isto foi corrigido desde a última auditoria.
- **Continua sem existir pasta `.git`.** Nada está versionado.
- `supabase/tests/database/rls.test.sql` (226 linhas) tem cobertura de
  caminho positivo e negativo (ex. teste explícito de que uma conta não vê
  histórias de outra), e as migrations somam 51 referências a políticas
  RLS. Ainda por executar de verdade — sem Docker local e sem git/CI a
  correr, continua sem confirmação real.
- `supabase/functions/ai-gateway/index.ts` confirma autenticação (401 sem
  Bearer válido) e verificação de quota antes do primeiro token, como
  esperado.
- Ficheiros como `apikey.txt`, `Application credentials_linkedin.txt` e
  `.env` existem no diretório do projeto com valores reais. Não reproduzo
  os valores aqui; confirmar que nenhum deles chega a ser commitado quando
  o git for finalmente inicializado.

## Skills sugeridas para a próxima sessão

Do repositório `skills-main` já analisado:

1. **git-guardrails-claude-code + setup-pre-commit** — antes de qualquer
   outra coisa. Inicializar o git com estas guardas já ativas evita repetir
   o risco de segredo exposto.
2. **tdd** — para corrigir os bugs 1 e 2 escrevendo primeiro o teste que
   falha (ex. "objetivos sem vírgula não deve gerar keyword de uma frase
   inteira"), depois o código.
3. **code-review** — correr antes de qualquer commit destas correções, o
   eixo "Spec" teria apanhado o bug do CTA/hashtags antes de chegar a nós.
4. **wayfinder / to-tickets** — para transformar `ghost-profile-linkedin-fase6-blocos.md`
   em tickets rastreáveis, em vez de markdown solto.

## Referências (não duplicar conteúdo, ler diretamente)

- `docs/ghost-profile-linkedin-prd-v2.md`
- `ghost-profile-linkedin-plr-agent-loop-v2.md`
- `docs/progress-log.md`
- `docs/threat-model.md`
