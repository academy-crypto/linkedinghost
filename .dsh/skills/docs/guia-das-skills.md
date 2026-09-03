# Guia das Skills

Este documento explica cada skill instalada em `C:\Dev\.dsh\skills\`: o que ela faz, quando usar, um exemplo de uso e como tirar o máximo proveito.

## Como as skills funcionam

Uma **skill** é um conjunto de instruções que o agente carrega sob demanda para executar um trabalho específico (revisar código, debugar, escrever uma spec, etc.). Existem dois tipos:

- **User-invoked** (chamadas por você): você digita `/nome-da-skill` no campo de mensagem, junto com o que quer (ex.: `/grill-me quero afiar minha ideia`). O agente então carrega e executa a skill.
- **Model-invoked** (chamadas pelo modelo): o agente reconhece automaticamente quando o pedido combina com a descrição de uma skill e a carrega sem você pedir (ex.: você diz "review desde o main" e o agente carrega `code-review`).

Se não souber qual usar, comece por `ask-matt` (o roteador).

---

# 1. Fluxo principal de engenharia (ideia → entrega)

Este é o caminho que a maioria do trabalho percorre: você tem uma ideia e quer que ela seja construída.

## ask-matt — o roteador

**Para que serve:** É o ponto de entrada. Um mapa que diz qual skill (ou sequência de skills) se encaixa na sua situação atual.

**Quando usar:** Sempre que você não souber por onde começar, qual skill usar, ou como encadear o trabalho (ex.: "como faço para transformar minha ideia em código?").

**Exemplo de uso:** `ask-matt` — quero construir um módulo de pagamentos e não sei qual skill usar.

**Como aproveitar ao máximo:** Use-o como guia mental sempre que estiver perdido. Ele organiza o fluxo em três grandes grupos: fluxo principal (idea → ship), on-ramps (situações de entrada) e saúde do codebase. Não é uma skill de "executar trabalho", é de "escolher o caminho".

## grill-with-docs — entrevista implacável com trilha de papel

**Para que serve:** Entrevista você de forma exaustiva (rodada após rodada de perguntas) para afiar uma ideia, plano ou design — e, de quebra, grava tudo em `CONTEXT.md` (glossário) e ADRs (decisões) conforme decide. É a versão *stateful* (com memória) do `grilling`.

**Quando usar:** Você está **dentro de um repositório/diretório de trabalho**, tem uma ideia que quer transformar em algo construível, e quer que o entendimento fique registrado em documentos. É o passo 1 recomendado do fluxo principal.

**Exemplo de uso:** `/grill-with-docs` — quero criar uma funcionalidade de assinaturas mensais para o app.

**Como aproveitar ao máximo:** Não saia respondendo às cegas. O agente pergunta uma rodada por vez, com uma **resposta recomendada** para cada pergunta — você pode aceitar rápido ou discordar. Ao final, terá um `CONTEXT.md` e ADRs prontos para alimentar `/to-spec` e `/to-tickets`. Mantenha tudo no **mesmo contexto da conversa** até o `/to-tickets` (não limpe o contexto no meio, senão perde o raciocínio acumulado).

## grill-me — entrevista implacável sem deixar rastros

**Para que serve:** O mesmo interrogatório do `grill-with-docs`, mas **sem estado**: não cria `CONTEXT.md` nem ADRs, não salva nada no repositório.

**Quando usar:** Você **não está** num diretório de trabalho (ex.: afiando um plano de carreira, um artigo, uma ideia de negócio, um design sem repositório). Se estiver num repositório, prefira `grill-with-docs` (é estritamente melhor).

**Exemplo de uso:** `/grill-me` — quero afiar o plano de lançamento do meu produto.

**Como aproveitar ao máximo:** Use quando quer só pensar melhor, sem o compromisso de gerar artefatos. Ao final da entrevista, a "fronteira" (perguntas pendentes) deve ficar vazia — é o sinal de que você chegou a um entendimento compartilhado.

## grilling — o motor de entrevista (base)

**Para que serve:** É a skill primitiva por trás de `grill-me`, `grill-with-docs`, `triage`, `wayfinder` e `improve-codebase-architecture`. Conduz uma entrevista em rodadas sobre uma árvore de decisões: a cada rodada pergunta a "fronteira" (decisões que já podem ser respondidas), numerando as perguntas e dando uma resposta recomendada para cada uma.

**Quando usar:** Diretamente, só quando você quer a entrevista pura, sem wrapper. Normalmente ela é acionada dentro de outras skills.

**Exemplo de uso:** (raramente usada diretamente) `grilling` — vamos stress-testar essa decisão de arquitetura.

**Como aproveitar ao máximo:** A regra de ouro: **fatos são trabalho do agente, decisões são suas**. O agente deve descobrir fatos sozinho (subagentes, arquivos, docs) e só te perguntar o que realmente é decisão sua. Se o agente perguntar algo que ele poderia pesquisar, cobra.

## domain-modeling — construir e afiar o modelo de domínio

**Para que serve:** Disciplina ativa de manter o **vocabulário do projeto** afiado: desafiar termos vagos, resolver palavras sobrecarregadas (ex.: "conta" significando três coisas diferentes), registrar decisões difíceis de reverter como ADRs e manter o `CONTEXT.md` como um glossário limpo.

**Quando usar:** Ao discutir terminologia do codebase, criar/editar `CONTEXT.md`, registrar/editar ADRs, ou quando um termo usado na conversa conflita com o que o glossário já define.

**Exemplo de uso:** "Você disse 'cancelamento', mas o glossário define cancelamento como X. Você quer dizer Y?" — e então atualiza o `CONTEXT.md` na hora.

**Como aproveitar ao máximo:** Peça que o agente chame a atenção **imediatamente** quando você usar um termo que conflita com o glossário. Atualize o `CONTEXT.md` inline (conforme os termos vão sendo resolvidos), nunca em lote. E só ofereça ADR quando a decisão for **difícil de reverter**, **surpreendente sem contexto** e resultado de **trade-off real** — senão, pula.

## codebase-design — vocabulário de módulos profundos

**Para que serve:** Fornece a linguagem compartilhada de design: **módulo**, **interface**, **profundidade**, **seam** (costura), **adapter**, **leverage**, **locality**. O princípio central é o **módulo profundo**: muito comportamento atrás de uma interface pequena, num seam limpo e testável.

**Quando usar:** Ao projetar ou melhorar a interface de um módulo, decidir onde fica um seam, tornar código mais testável ou "navegável por IA". Também é puxada por `tdd`, `improve-codebase-architecture` e `setup-ts-deep-modules`.

**Exemplo de uso:** O agente pergunta: "este módulo é raso (interface quase tão complexa quanto a implementação) — que tal esconder mais complexidade atrás de menos métodos?" Aplicar o **teste da deleção**: se deletar o módulo e a complexidade reaparecer em N chamadores, ele está ganhando o lugar.

**Como aproveitar ao máximo:** Use os termos exatos (não diga "componente", "serviço", "API", "boundary"). Aplique os princípios: *a interface é a superfície de teste* (callers e testes cruzam o mesmo seam), *um adapter é seam hipotético, dois adapters é seam real*. Para explorar interfaces alternativas, use o padrão "design it twice": subagentes paralelos projetando a interface de formas radicalmente diferentes.

## prototype — protótipo descartável que responde a uma pergunta de design

**Para que serve:** Construir um protótipo (código descartável) para responder a uma pergunta de design: "esse modelo de estado / lógica faz sentido?" ou "como deveria ser essa UI?".

**Quando usar:** Quando uma pergunta precisa de uma **resposta executável** (estado, lógica de negócio, UI que precisa ser vista), não de uma resposta no papel. É o desvio no passo 2 do fluxo principal, mas serve a qualquer momento.

**Exemplo de uso:** `/prototype` — quero ver como ficaria essa tela de checkout com esse fluxo de cupons.

**Como aproveitar ao máximo:** O protótipo é **descartável desde o dia 1** (sem testes, sem polish, sem persistência). Ao final: dobre a decisão validada no código real e **capture o protótipo como fonte primária** — commite num branch `prototype/<nome>` fora do main e aponte para ele no issue de implementação.

## handoff — documento de passagem para outro agente

**Para que serve:** Compacta a conversa atual num **documento de handoff** em Markdown, para que um agente novo (outra sessão) possa continuar o trabalho sem repetir todo o contexto.

**Quando usar:** Ao cruzar uma **fronteira de fase**: mudar de harness, de diretório, passar para um colega, ou bifurcar uma subtarefa no meio de uma fase. Inclui uma seção "sugestões de skills" para o próximo agente.

**Exemplo de uso:** `/handoff` — a próxima sessão vai implementar o ticket #4.

**Como aproveitar ao máximo:** Não duplique o que já está em specs/planos/ADRs/issues/commits — **referencie por caminho ou URL**. Redija informações sensíveis. Use o argumento para descrever o foco da próxima sessão.

## claude-handoff — passagem imediata para agente em background

**Para que serve:** Igual ao `handoff`, mas em vez de salvar o arquivo, **lança imediatamente um agente em background** com o resumo como prompt (`claude --bg --name "<nome>" "<resumo>"`), que começa a trabalhar na hora.

**Quando usar:** Quando você quer que o trabalho continue **agora**, sem esperar você abrir outra sessão. O agente roda em background e você gerencia com `claude agents`.

**Exemplo de uso:** `/claude-handoff` — corrigir o bug de login.

**Como aproveitar ao máximo:** Sempre dê um `--name` descritivo (ex.: "Fix login bug") para identificar o job na lista. O resumo vira o prompt do agente, então **redija segredos** (API keys, senhas, PII). Inclua "sugestões de skills".

## to-spec — transformar a conversa em spec

**Para que serve:** Sintetiza tudo que já foi discutido (conversa + entendimento do codebase) num **spec** e publica no issue tracker do projeto. **Não entrevista** — só sintetiza o que já se sabe.

**Quando usar:** Após o `grill-with-docs` (ideia afiada), quando você tem um entendimento compartilhado e quer um documento de spec formal, com user stories, decisões de implementação, decisões de teste, fora de escopo e notas.

**Exemplo de uso:** `/to-spec` — vira a spec da funcionalidade de assinaturas.

**Como aproveitar ao máximo:** O spec tem seções fixas: Problem Statement, Solution, **User Stories** (lista LONGA e numerada no formato "Como um <ator>, eu quero <feature>, para que <benefício>"), Implementation Decisions (módulos/interfaces, **sem caminhos de arquivo nem trechos de código**), Testing Decisions e Out of Scope. Decida antes as **costuras (seams) de teste** — preferindo as existentes, e idealmente apenas uma. Ele já sai com label `ready-for-agent`.

## to-tickets — quebrar spec/plano em tickets

**Para que serve:** Divide um plano, spec ou conversa em **tickets tracer-bullet**: fatias verticais completas (atravessam todas as camadas — schema, API, UI, testes), cada uma demoável sozinha e declarando suas **arestas de bloqueio** (o que precisa terminar antes dela começar).

**Quando usar:** Após ter um spec (ou plano), quando o trabalho é grande demais para um único contexto. Cada ticket cabe num contexto novo; trabalhe a **fronteira** (tickets sem bloqueadores) primeiro.

**Exemplo de uso:** `/to-tickets` — a spec de assinaturas vira 8 tickets com dependências.

**Como aproveitar ao máximo:** Cada ticket é uma **fatia vertical** (não horizontal por camada). Apresente a quebra para o usuário e pergunte: a granularidade está boa? As arestas de bloqueio estão corretas? **Refatorações largas** (ex.: renomear uma coluna que espalha pelo codebase) são exceção: sequencie como *expand–contract* (expande ao lado do antigo → migra em lotes → contrai). Publique na ordem de dependência (bloqueadores primeiro).

## implement — implementar o trabalho descrito

**Para que serve:** Implementa o trabalho descrito por uma spec ou conjunto de tickets, usando TDD nas costuras previamente acordadas, rodando typecheck/testes, revisando com `code-review` ao final e commitando na branch atual.

**Quando usar:** No fluxo principal, quando o trabalho **não é multi-sessão** (cabe no contexto atual) — ou, num fluxo multi-sessão, um ticket por vez a partir da fronteira.

**Exemplo de uso:** `/implement` — implementa o ticket #3 (bloqueadores já concluídos).

**Como aproveitar ao máximo:** Deixe a skill puxar `/tdd` (uma fatia vermelha→verde por vez) e `/code-review` internamente. Se houver múltiplos tickets independentes, limpe o contexto entre cada `/implement` — cada ticket é autocontido.

## implement-spec — implementar uma spec inteira com subagentes

**Para que serve:** Implementa uma **spec completa** num único PR e branch, coordenando **subagentes implementadores** em background (máxima concorrência), cada um no seu worktree/branch, com um subagente de *merge* consolidando o trabalho no branch do PR.

**Quando usar:** Quando você tem uma spec com tickets associados e quer a implementação toda de uma vez, com concorrência máxima, em vez de ticket a ticket.

**Exemplo de uso:** `/implement-spec` — a spec de assinaturas, todos os tickets.

**Como aproveitar ao máximo:** Trate os tickets como **grafo de tarefas** (não lista de passos): sempre existe uma fronteira de tickets prontos. Comunicação com subagentes deve ser **esparsa**, por **ponteiros de contexto** (spec, tickets, notas de pesquisa, commits) — não duplique informação. Use um subagente de exploração (que salve notas num diretório fora do repo) para os implementadores focarem só em código. Ao final: `/code-review` no branch do PR, corrigir tudo num único subagente, marcar PR pronto.

## tdd — desenvolvimento orientado a testes

**Para que serve:** Referência do loop vermelho → verde. Ensina o que é um bom teste, onde os testes ficam (costuras), os anti-padrões e as regras do ciclo.

**Quando usar:** Quando você quer construir uma funcionalidade ou corrigir bug **test-first**, menciona "red-green-refactor", ou quer testes de integração. Também é puxada internamente por `/implement`.

**Exemplo de uso:** O agente escreve primeiro o teste que falha na costura acordada, depois o código mínimo para passá-lo — uma fatia por vez.

**Como aproveitar ao máximo:** **Teste apenas em costuras pré-acordadas** — antes de escrever qualquer teste, escreva e confirme com o usuário as costuras (interfaces públicas) sob teste. Evite os anti-padrões: testes acoplados à implementação, tautológicos (que recalculam o esperado do próprio código), e **fatias horizontais** (escrever todos os testes antes de toda a implementação — teste o *formato* em vez do comportamento). Refatoração **não faz parte do ciclo** — pertence à revisão.

## code-review — revisão de dois eixos

**Para que serve:** Revisa o diff entre `HEAD` e um ponto fixo (commit, branch, tag, merge-base) em **dois eixos separados**: **Standards** (o código segue os padrões documentados do repo?) e **Spec** (o código implementa fielmente o issue/spec de origem?). Os dois eixos rodam em **subagentes paralelos** e os resultados são apresentados lado a lado.

**Quando usar:** Para revisar um branch, um PR, mudanças em progresso, ou "review desde X".

**Exemplo de uso:** `code-review` — revise as mudanças desde o main. (Também é puxada ao final de `/implement`.)

**Como aproveitar ao máximo:** Forneça um ponto fixo claro. O eixo Standards inclui um **baseline de code smells** de Fowler (nomes misteriosos, código duplicado, feature envy, data clumps, primitive obsession, switches repetidos, shotgun surgery, etc.) que se aplica mesmo quando o repo não documenta nada — mas um padrão documentado **sempre sobrepõe** o baseline. Os eixos são deliberadamente separados: não deixe o agente mesclar/ranquear entre eles. O resultado é um resumo de uma linha por eixo: total de achados e o pior problema de cada um.

---

# 2. On-ramps e manutenção do codebase

## triage — triagem de issues e PRs externos

**Para que serve:** Move issues (e PRs externos, se configurado) por uma máquina de estados de papéis de triagem: categorias `bug`/`enhancement` e estados `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. Classifica, verifica, grilla se preciso e escreve briefs prontos para agentes.

**Quando usar:** **Somente para issues que você não criou**: relatos de bug, pedidos de feature que chegam crus. (Tickets vindos de `/to-tickets` já estão prontos para agente — **não triage**.)

**Exemplo de uso:** `/triage` — mostre o que precisa da minha atenção. Depois: "veja o #42" ou "mova o #42 para ready-for-agent".

**Como aproveitar ao máximo:** O agente primeiro **verifica a alegação** (reproduz o bug a partir dos passos do relator) antes de grillar — uma verificação confirmada gera um brief muito mais forte. Ao passar para `ready-for-agent`, ele posta um **agent brief** (veja `AGENT-BRIEF.md`). Todo comentário/issue postado começa com o aviso: `> *This was generated by AI during triage.*`. Para `wontfix` por rejeição de enhancement, o pedido vai para a base de conhecimento `.out-of-scope/`.

## diagnosing-bugs — diagnóstico de bugs difíceis

**Para que serve:** Disciplina em fases para bugs difíceis e regressões de performance. O coração é a **Fase 1: construir um feedback loop apertado** (um comando que já fica vermelho *nesse* bug). Depois: reproduzir + minimizar, formular hipóteses falsificáveis, instrumentar (uma variável por vez), corrigir com teste de regressão, e limpar.

**Quando usar:** Quando você diz "diagnostique"/"debugue isto", ou reporta algo quebrado/lançando/falhando/lento — especialmente bugs que resistem à primeira olhada, flakes intermitentes ou regressões.

**Exemplo de uso:** "O checkout às vezes trava na integração — diagnostique." O agente primeiro constrói um loop (teste/curl/script) que fica vermelho no bug, só então levanta hipóteses.

**Como aproveitar ao máximo:** **Não deixe o agente pular para hipóteses antes de ter um loop vermelho** — essa é a falha exata que a skill previne. O loop deve ser vermelho-capaz (pega o seu sintoma exato), determinístico, rápido (segundos) e executável sem você. **Redija segredos** em tudo que for exibido (`<REDACTED>`). Mostre as 3–5 hipóteses ranqueadas **antes de testar** — seu conhecimento de domínio pode re-ranquear na hora. Escreva o teste de regressão **antes** da correção, mas só se houver uma costura correta; se não houver, **essa é a descoberta** (sinal para `improve-codebase-architecture`).

## improve-codebase-architecture — encontrar oportunidades de aprofundamento

**Para que serve:** Escaneia o codebase em busca de **oportunidades de aprofundamento** (refactors que transformam módulos rasos em profundos), apresenta candidatos como um **relatório HTML visual** (com diagramas antes/depois, Tailwind + Mermaid via CDN) e depois grilla você sobre o candidato escolhido.

**Quando usar:** Quando você tem um momento livre para deixar o codebase melhor para agentes operarem. É o levantamento que acha os candidatos; `codebase-design` é a bancada para desenhar o escolhido.

**Exemplo de uso:** `/improve-codebase-architecture` — o agente escaneia, gera `architecture-review-<timestamp>.html` no temp e abre no navegador: "Qual desses gostaria de explorar?"

**Como aproveitar ao máximo:** **Escopo antes de escanear (YAGNI)**: priorize as partes que mudaram recentemente (hot spots via `git log`). Peça que use o vocabulário do `CONTEXT.md` para o domínio e o do `codebase-design` para a arquitetura (não "FooBarHandler", mas "módulo de intake de Orders"). Use o **teste da deleção** para suspeitas de módulos rasos. Não proponha interfaces ainda — só apresente candidatos e deixe você escolher. Quando você rejeitar um candidato com motivo sólido, ofereça registrar um ADR para que revisões futuras não o sugiram de novo.

## wayfinder — planejar esforços enormes e nebulosos

**Para que serve:** Para esforços grandes demais para uma sessão de agente e envoltos em "névoa" (o caminho até o destino não está visível). Traça um **mapa compartilhado** de **tickets de decisão** no issue tracker e os resolve um a um — produzindo **decisões, não entregáveis** — até o caminho clarear.

**Quando usar:** Ideia vaga e enorme (greenfield, feature gigante), onde a rota não é visível. **Não** use para features bem escopadas que cabem numa sessão — é mais lento e denso.

**Exemplo de uso:** `/wayfinder` — quero construir um produto novo inteiro mas não sei por onde começar.

**Como aproveitar ao máximo:** Tipos de ticket: `research` (AFK, via skill `research`), `prototype` (HITL, via skill `prototype`), `grilling` (HITL, via `grilling` + `domain-modeling`), `task` (trabalho manual que desbloqueia decisão). **Nunca resolva mais de um ticket por sessão** (exceto research). O mapa tem seções Destination, Notes, Decisions so far, Not yet specified (névoa) e Out of scope. Quando o caminho clarear, ele **faz handoff** — não constrói: mescle no fluxo principal em `/to-spec`. Refira tickets **pelo nome**, nunca por número puro.

---

# 3. Apoio, utilidades e aprendizado

## research — pesquisa em fontes primárias

**Para que serve:** Dispara um **agente em background** para investigar uma pergunta contra **fontes primárias** (docs oficiais, código-fonte, specs, APIs de primeira parte), seguir cada afirmação até a fonte que a possui, e salvar os achados num único arquivo Markdown citado no repo.

**Quando usar:** Quando você quer um tópico pesquisado, fatos de docs/API levantados, ou quer delegar a leitura a um agente de fundo enquanto continua trabalhando.

**Exemplo de uso:** "Pesquise como funciona o pagamento por QR code na API do Pix (documentação oficial) e salve os achados em `notes/pix.md`."

**Como aproveitar ao máximo:** Insista em **fontes primárias**, não resumos de terceiros. O resultado é algo para **levar para dentro** do fluxo (em `/grill-with-docs`), alimentando o pensamento — não substituindo-o.

## resolving-merge-conflicts — resolver conflitos de merge/rebase

**Para que serve:** Trabalha um conflito de merge/rebase em progresso, hunk por hunk, resolvendo pela **intenção** rastreada até a fonte primária de cada lado (mensagens de commit, PRs, issues) — não "escolhendo linhas". Depois roda os checks automáticos e conclui a operação.

**Quando usar:** Quando você já está no meio de um conflito de merge ou rebase.

**Exemplo de uso:** "O merge da branch de pagamentos deu conflito em 5 arquivos."

**Como aproveitar ao máximo:** Preserve ambas as intenções quando possível; onde incompatíveis, escolha a que casa com o objetivo declarado do merge e **anote o trade-off**. **Nunca invente comportamento novo** e **nunca `--abort`**. Descubra os checks do projeto (typecheck → testes → format) e rode-os.

## wizard — assistente bash para passos só humanos

**Para que serve:** Gera um **script bash interativo** que guia uma pessoa, passo a passo, por procedimentos manuais tediosos: provisionar infraestrutura, configurar credenciais/segredos de CI, navegar em dashboards de terceiros, rodar migração/cutover única. Abre cada URL, diz o que clicar/copiar, captura valores, escreve em `.env` e GitHub secrets, confirma em cada etapa.

**Quando usar:** Quando o agente esbarra numa parede que **só um humano** pode atravessar (credenciais, acesso externo). **Não** use para passos que o agente pode fazer sozinho.

**Exemplo de uso:** O agente precisa da API key do Stripe do usuário → gera um wizard que abre o dashboard, mostra onde revelar a chave, captura (entrada oculta), escreve em `.env` e cria o secret no GitHub Actions.

**Como aproveitar ao máximo:** Cada etapa deve abrir a URL **antes** de pedir o valor; use entrada secreta para segredos; `write_env` para todo valor persistido; `set_secret` só para o que o CI precisa; `confirm` antes de qualquer ação irreversível. A UX já está pronta no `template.sh` — o trabalho é escopar o procedimento e escrever as etapas. É efêmero por padrão (apaga quando o job acaba); commite só se quiser um caminho de setup repetível.

## to-questionnaire — transformar decisão em questionário

**Para que serve:** Transforma algo que você não consegue responder sozinho num **questionário** em Markdown para outra pessoa preencher (async ou numa reunião). O destinatário detém conhecimento que você não tem; o questionário extrai isso dele.

**Quando usar:** Quando o que está te bloqueando está na cabeça de **outra pessoa** (não na sua nem no codebase). É o inverso do `grill-me`: em vez de entrevistar você sobre o assunto, entrevista você sobre o **envio** (para quem vai, o que precisa de volta).

**Exemplo de uso:** `/to-questionnaire` — preciso que o CTO decida sobre a carga esperada do sistema no lançamento.

**Como aproveitar ao máximo:** **Grille o envio, não o assunto**: duas perguntas só — quem é o destinatário (papel, expertise, relação) e o que você precisa de volta (decisões/fatos concretos). O documento tem: Purpose, Context (parágrafo orientador), How to answer, temas em seções `##` com perguntas **mais importantes primeiro**, e um catch-all final. Cada pergunta é uma ideia só, com um espaço de resposta abaixo.

## wait-what — "espera, não entendi" (re-pitch)

**Para que serve:** Correção para uma mensagem que não chegou: o agente **re-apresenta** o que acabou de dizer com o contexto que faltava, em Inglês Técnico Simplificado (ASD-STE100), usando o vocabulário ubíquo do `CONTEXT.md`.

**Quando usar:** No meio de uma conversa, dentro de qualquer outra skill, quando uma explicação do agente não fez sentido para você.

**Exemplo de uso:** Você diz "não entendi a parte da integração" e o agente re-explica com mais contexto e termos do glossário.

**Como aproveitar ao máximo:** Funciona **depois do fato**. A cura preventiva é o `/grill-with-docs` (uma linguagem compartilhada acordada cedo impede o jargão de chegar).

## teach — ensinar um conceito ao longo de várias sessões

**Para que serve:** Ensina um tópico de forma **stateful** (com memória), tratando o diretório atual como um **workspace de ensino**: `MISSION.md` (a razão do aprendizado), `RESOURCES.md` (recursos de alta confiança), `learning-records/` (o que você já aprendeu), `lessons/` (lições HTML autocontidas e bonitas), `reference/` (folhas de referência) e `assets/` (componentes reutilizáveis).

**Quando usar:** Quando você quer aprender algo de verdade, em profundidade, ao longo de múltiplas sessões.

**Exemplo de uso:** `/teach` — quero aprender TypeScript avançado (tipos condicionais).

**Como aproveitar ao máximo:** Distinga **fluency** (recuperação no momento) de **storage strength** (retenção de longo prazo) — o objetivo é o segundo, via dificuldade desejável (prática de recuperação, espaçamento, interleaving). Nunca confie só no conhecimento paramétrico do agente: primeiro popular `RESOURCES.md` com recursos de alta qualidade. Cada lição deve ser curta, com uma **vitória tangível**, ligada à missão e na sua **zona de desenvolvimento proximal**. Para perguntas que exigem sabedoria, o agente responde mas encaminha a uma **comunidade**.

## loop-me — especificar workflows a partir de loops da sua vida

**Para que serve:** Roda um `grilling` stateful cuja única saída são **specs de workflow** em `workflows/*.md`, usando a lente de **loops**: padrões recorrentes na sua vida (carreira, semana, manhã) que, por serem previsíveis, valem ser **delegados**.

**Quando usar:** Quando você quer desenhar workflows (automações/repetições) para construir, dentro deste workspace.

**Exemplo de uso:** `/loop-me` — quero um workflow que resume os emails da manhã em um brief.

**Como aproveitar ao máximo:** Vocabulário-chave: **trigger** (evento ou agendamento — evento costuma ser mais eficiente), **checkpoint** (ponto humano no loop), **push right** (empurre o checkpoint o mais tarde possível — máximo trabalho antes de envolver o humano), **brief** (resumo curto e decisório, não o output cru). O spec está pronto quando um agente implementador pudesse construí-lo **sem fazer nenhuma pergunta**.

## retro — retrospectiva da sessão de codificação

**Para que serve:** Conduz uma **retrospectiva** da sessão (ou de uma sessão especificada), propondo melhorias no **ambiente do agente** para execuções futuras, em categorias: navegação, checks automatizados, padrões de código (para o agente revisor), AGENTS.md global, economia de ferramentas, no-ops, acesso a informação.

**Quando usar:** Quando você quer melhorar como o agente trabalha neste repo — geralmente ao final de um ciclo de trabalho.

**Exemplo de uso:** `/retro` — retrospectiva da sessão de hoje.

**Como aproveitar ao máximo:** Pense em duas etapas: **implementação** (mais pressão de contexto) e **revisão** (menos). Os padrões de codificação devem ser impostos pelo agente **revisor**, não pelo implementador. Candidatos apresentados **em ordem de severidade**. Alimente o resultado em `writing-for-agents` e nas suas instruções de steering.

## writing-for-agents — escrever documentos que agentes consomem

**Para que serve:** Referência para escrever qualquer documento que um agente consome: uma skill, `AGENTS.md`/`CLAUDE.md`, docs alcançadas por ponteiro. Ensina sobre **ponteiros de contexto** (referências que nomeiam material fora do contexto e codificam quando alcançá-lo), as duas cargas (contexto vs. cognitiva), a hierarquia da informação (passo in-file → referência in-file → referência divulgada), critérios de conclusão claros, palavras-guia e poda.

**Quando usar:** Ao criar/editar skills, modificar `AGENTS.md` ou `CLAUDE.md`, ou escrever docs que agentes leem por ponteiro.

**Exemplo de uso:** O agente refatora uma skill para mover uma regra longa para um arquivo referenciado por um ponteiro de contexto, e reescreve o gatilho do ponteiro para acionar na ramificação certa.

**Como aproveitar ao máximo:** **Palavras-guia** (leading words): conceitos compactos já presentes no pré-treinamento do modelo (*tracer bullets*, *fog of war*) que ancoram regiões de comportamento com pouquíssimos tokens. **Negação é o modo de falha**: proibir arrasta o comportamento proibido para o contexto — promova o **alvo positivo**. **Poda**: uma fonte de verdade por significado, sem duplicação, sem restate do ambiente (config/package.json são fontes de verdade), caçando no-ops.

---

# 4. Configuração e infraestrutura

## setup-matt-pocock-skills — configurar o repo para as skills de engenharia

**Para que serve:** **Pré-requisito** para o primeiro fluxo de engenharia. Configura o repo: o **issue tracker** (GitHub/GitLab/markdown local/outro), o **vocabulário de labels de triagem** (os 5 papéis) e o **layout de docs de domínio** (single-context vs. multi-context).

**Quando usar:** **Antes** do primeiro uso das outras skills de engenharia (`to-spec`, `to-tickets`, `triage`, etc.), que leem `docs/agents/*.md`.

**Exemplo de uso:** `/setup-matt-pocock-skills` — configurar o repo para usar as skills.

**Como aproveitar ao máximo:** É prompt-driven, não um script determinista: explora, apresenta, **confirma com você** e escreve. Ele edita `CLAUDE.md` (se existir) ou `AGENTS.md` — **nunca cria um se o outro existe**. Depois de pronto, você pode editar `docs/agents/*.md` à mão; só re-rode se quiser trocar de tracker ou recomeçar.

## setup-pre-commit — hooks de pre-commit (Husky + lint-staged)

**Para que serve:** Configura hooks de pre-commit: **Husky**, **lint-staged** rodando Prettier nos arquivos staged, config Prettier (se faltar), e typecheck + testes no hook.

**Quando usar:** Quando você quer adicionar hooks de pre-commit, configurar Husky/lint-staged, ou ter formatação/typecheck/testes no commit.

**Exemplo de uso:** `/setup-pre-commit` no repo do seu projeto Node.

**Como aproveitar ao máximo:** Detecta o gerenciador de pacotes (npm/pnpm/yarn/bun) sozinho. Se o repo não tem scripts `typecheck`/`test`, **omite** essas linhas e te avisa. O commit final (`Add pre-commit hooks...`) passa pelos próprios hooks novos — um bom smoke test. Husky v9+ não precisa de shebang.

## setup-ts-deep-modules — fazer cada pacote ser um módulo profundo

**Para que serve:** Instala [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) e regras que fazem cada pacote do repo ser um **módulo profundo**: a superfície pública são os **entry points** (arquivos na raiz do pacote), e tudo em subpastas (`lib/`, `tests/`) fica **privado** — importável apenas via entry point. Provas que as regras "mordem" (passa → falha → passa).

**Quando usar:** Quando você quer impor limites de fronteira por pacote num repo TypeScript, desencorajar barrel files e deep imports.

**Exemplo de uso:** `/setup-ts-deep-modules` — aplicar a convenção de módulos profundos no repo.

**Como aproveitar ao máximo:** Quatro regras de `error`: (1) fora do pacote importa só entry points; (2) dentro do pacote liberdade total; (3) testes importam só entry points (e seus próprios fixtures), nunca internos de subpasta; (4) sem ciclos. **Entry points, não barrel**: vários entry points pequenos (`index.ts`, `client.ts`, `server.ts`) em vez de um index gigante. O `$1` back-reference do config é o que permite acesso interno — não achate. Ao final, `lint:boundaries` deve **passar, falhar no deep import, e passar de novo**.

## git-guardrails-claude-code — bloquear comandos git perigosos

**Para que serve:** Instala um hook `PreToolUse` no Claude Code que **intercepta e bloqueia** comandos git perigosos antes de executar: `git push` (incl. `--force`), `git reset --hard`, `git clean -f/-fd`, `git branch -D`, `git checkout .`/`git restore .`.

**Quando usar:** Quando você quer evitar operações git destrutivas, adicionar hooks de segurança, ou bloquear push/reset no Claude Code.

**Exemplo de uso:** `/git-guardrails-claude-code` — me proteja de comandos git destrutivos.

**Como aproveitar ao máximo:** Você escolhe o escopo: **projeto apenas** (`.claude/settings.json`) ou **todos os projetos** (`~/.claude/settings.json`). Depois da instalação, o agente pergunta se você quer adicionar/remover padrões da lista bloqueada — personalize o script. A verificação é um teste rápido: o hook deve sair com código 2 e imprimir BLOCKED.

## migrate-to-shoehorn — migrar testes de `as` para shoehorn

**Para que serve:** Migra arquivos de teste de asserções `as` para a biblioteca `@total-typescript/shoehorn` (dados parciais com type-safety), substituindo `as Type` por `fromPartial()` e `as unknown as Type` por `fromAny()`.

**Quando usar:** Quando você menciona shoehorn, quer substituir `as` em testes, ou precisa de dados parciais de teste. **Apenas código de teste** — nunca código de produção.

**Exemplo de uso:** "Migre os testes do módulo de requests para shoehorn."

**Como aproveitar ao máximo:** Use `fromPartial()` para dados parciais que ainda passam no type-check, `fromAny()` para dados intencionalmente errados (testes de erro), `fromExact()` para forçar objeto completo. Fluxo: instale, encontre os `as` (`grep -r " as [A-Z]" --include="*.test.ts"`), substitua, rode o type check.

## scaffold-exercises — criar estruturas de exercícios

**Para que serve:** Cria estruturas de diretórios de exercícios (seções `XX-section/`, exercícios `XX.YY-name/`, com subpastas `problem/`, `solution/`, `explainer/`) que passam no lint, com readmes e stubs.

**Quando usar:** Quando você quer criar exercícios, stubs de exercícios, ou montar uma seção de curso.

**Exemplo de uso:** `/scaffold-exercises` — crie a seção 05 de memória com 3 exercícios.

**Como aproveitar ao máximo:** Ao renomear/renumerar exercícios, use `git mv` (preserva histórico) e re-rode o lint depois. Ao stubar, o padrão é `explainer/` salvo se o plano disser o contrário. Cada readme deve ser **não vazio** e sem links quebrados.

---

# 5. Escrita

## writing-fragments — escrita, fase "explore": colher fragmentos

**Para que serve:** **Exploração pura**: roda uma sessão de grilling que produz **fragmentos** (sentenças afiadas, vinhetas, meias-ideias, citações, palavras-guia) num único arquivo Markdown, **sem impor estrutura**. Não é hora de montar o artigo — é de alargar o espaço do que poderia ser escrito.

**Quando usar:** No começo de um trabalho de escrita, quando você ainda está descobrindo sobre o que quer escrever.

**Exemplo de uso:** `/writing-fragments` — quero escrever sobre como penso em arquitetura. O agente entrevista e colhe fragmentos no arquivo.

**Como aproveitar ao máximo:** O **fragmento mais valioso é a palavra-guia** (leading word): um termo compacto que dá nome a uma ideia recorrente (como *tracer bullets* ou *fog of war*) e molda estrutura/título depois. O arquivo tem um H1 de título de trabalho e mais nada; fragmentos separados por `---`, sem headings, sem tags. O agente **anexa silenciosamente** (sem caixas de diálogo de salvamento) e **re-lê do disco antes de cada escrita** para preservar suas edições.

## writing-shape — escrita, fase "exploit": moldar o material em artigo

**Para que serve:** **Exploração feita**: o material (fragmentos ou prosa crua) é a matéria-prima fixa. Uma sessão que molda o material em um **artigo separado**, parágrafo por parágrafo, com base num sistema de **grounding** (todo conceito precisa estar "aterrado" — ou o leitor já sabe, ou um bloco o introduz antes de outro usá-lo).

**Quando usar:** Quando você já tem o material bruto e quer estruturá-lo num artigo acabado, parágrafo por parágrafo, em colaboração.

**Exemplo de uso:** `/writing-shape` — o material está em `notas.md`, quero o artigo.

**Como aproveitar ao máximo:** O agente propõe 2–3 **aberturas candidatas** (cada uma implicando uma tese/ângulo diferente) e você escolhe ou compõe um híbrido — isso define o resto. Cresça parágrafo por parágrafo perguntando "dado essa abertura, o que o leitor precisa ouvir em seguida?"; **discuta o formato** (prosa vs. lista, inline vs. callout, tabela vs. estrutura repetida, citação vs. paráfrase, code block vs. inline). O material bruto é **read-only** para esta skill — trate-o como pedreira, não script. Se faltar algo, o agente nomeia a lacuna explicitamente.

## writing-beats — escrita, exploit: montar uma jornada de beats

**Para que serve:** Como o `writing-shape`, mas em vez de parágrafos contínuos, monta uma **jornada de beats** (movimentos discretos — cena, ponto, pergunta, aparte, twist), estilo choose-your-own-adventure: o agente escreve um beat por vez, re-lê o arquivo do disco, e oferece 2–3 próximos beats candidatos.

**Quando usar:** Quando você quer compor um texto em unidades discretas ("beats") com escolhas de direção a cada passo, e o material bruto já está fixo.

**Exemplo de uso:** `/writing-beats` — o material está em `material.md`, monte o artigo por beats.

**Como aproveitar ao máximo:** Mesma regra de **grounding**: um beat só pode apoiar conceitos já aterrados (pré-requisitos + introduzidos). Um beat é **um** movimento — se precisa de cinco parágrafos e três subtítulos, são dois beats grudados; divida. Escreva **um beat por vez, nunca adiante**; re-leia do disco antes de cada escrita; preserve edições do usuário. O artigo termina quando a **jornada está completa**, não quando a pilha de material acaba — sobrar material é normal.

---

# Resumo rápido (tabela de bolso)

| Skill | Tipo | O que faz | Quando usar |
|---|---|---|---|
| `ask-matt` | user | Roteador | Não sabe qual skill usar |
| `grill-with-docs` | user | Entrevista + docs (CONTEXT.md/ADRs) | Afiar ideia **dentro** de um repo |
| `grill-me` | user | Entrevista sem estado | Afiar ideia **fora** de um repo |
| `grilling` | model | Motor de entrevista em rodadas | Base das outras; entrevista pura |
| `domain-modeling` | model | Glossário + ADRs | Terminologia, CONTEXT.md, ADRs |
| `codebase-design` | model | Vocabulário de módulos profundos | Projetar/melhorar interfaces |
| `prototype` | model | Protótipo descartável | Responder pergunta de design com código |
| `handoff` | user | Documento de passagem | Passar trabalho a outro agente/sessão |
| `claude-handoff` | user | Passagem p/ agente background | Continuar o trabalho imediatamente |
| `to-spec` | user | Conversa → spec | Entendimento pronto para virar spec |
| `to-tickets` | user | Spec → tickets com bloqueios | Trabalho grande demais p/ 1 sessão |
| `implement` | user | Implementa spec/tickets | Fluxo não multi-sessão, ou 1 ticket |
| `implement-spec` | user | Implementa spec inteira (subagentes) | Spec completa, máxima concorrência |
| `tdd` | model | Test-first (red → green) | Construir/fixar test-first |
| `code-review` | model | Revisão 2 eixos (Standards+Spec) | Revisar branch/PR/diff |
| `triage` | user | Triagem de issues/PRs externos | Issues que você **não** criou |
| `diagnosing-bugs` | model | Loop de diagnóstico | Bugs difíceis/regressões |
| `improve-codebase-architecture` | user | Achar oportunidades de aprofundamento | Manutenção proativa do codebase |
| `wayfinder` | user | Mapa de tickets de decisão | Esforço enorme e nebuloso |
| `research` | model | Pesquisa em fontes primárias (bg) | Delegar leitura, juntar fatos |
| `resolving-merge-conflicts` | model | Resolver conflitos por intenção | Já no meio de um conflito |
| `wizard` | model | Script bash p/ passos humanos | Credenciais, CI, dashboards externos |
| `to-questionnaire` | user | Decisão → questionário p/ terceiros | Bloqueio está na cabeça de outro |
| `wait-what` | user | Re-pitch de mensagem perdida | Explicação não fez sentido |
| `teach` | user | Ensino stateful multi-sessão | Aprender em profundidade |
| `loop-me` | user | Specs de workflows (loops) | Desenhar automações da sua vida |
| `retro` | user | Retrospectiva da sessão | Melhorar o ambiente do agente |
| `writing-for-agents` | model | Escrever docs p/ agentes | Skills, AGENTS.md, docs |
| `setup-matt-pocock-skills` | user | Configura repo p/ as skills | Antes do 1º fluxo de engenharia |
| `setup-pre-commit` | model | Husky + lint-staged + prettier | Adicionar hooks de pre-commit |
| `setup-ts-deep-modules` | user | Dependency-cruiser p/ módulos profundos | Impor fronteiras de pacote |
| `git-guardrails-claude-code` | model | Bloquear git destrutivo | Segurança contra push/reset/clean |
| `migrate-to-shoehorn` | model | Migrar testes `as` → shoehorn | Substituir `as` em testes |
| `scaffold-exercises` | model | Estruturas de exercícios | Criar exercícios/seções de curso |
| `writing-fragments` | user | Escrita: colher fragmentos | Descobrir sobre o que escrever |
| `writing-shape` | user | Escrita: moldar em artigo | Estruturar material bruto |
| `writing-beats` | user | Escrita: jornada de beats | Compor em unidades discretas |

> **Dica final:** a maioria das skills de engenharia assume que o repo foi configurado com `/setup-matt-pocock-skills` (issue tracker, labels de triagem e layout de domínio). Rode-o antes do seu primeiro fluxo completo.
