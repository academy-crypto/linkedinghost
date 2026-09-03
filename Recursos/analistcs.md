name: analytics description: > Análise de métricas LinkedIn, SSI, progresso do projeto e ficheiros de dados. Ativa quando o utilizador partilhar ficheiros Excel de analytics do LinkedIn, pedir análise de SSI, quiser ver progresso do projeto, mencionar métricas, impressões, engagement, alcance, ou pedir "como estou a sair?", "analisa estes dados", "qual é o progresso", "lê este ficheiro de analytics". Também ativa para gerar ficheiros de progresso de sessão e relatórios de estado.
Skill: Analytics — Sindicato de Carreira v2.0
Ficheiros a Consultar
Tarefa	Ficheiro
Progresso editorial	Semana[N]_LinkedIn_FINAL.docx (semana correspondente)
Histórico de sessões	progresso_sessao_DD_MM_AAAA.txt (mais recente primeiro)
Analytics LinkedIn	Ficheiros .xlsx partilhados pelo utilizador

Regra de continuidade: ler sempre o ficheiro de progresso mais recente antes de qualquer análise. O estado real está nesse ficheiro, não no contexto estático do Orquestrador.

Regra de cobertura temporal: antes de comparar métricas de dois ficheiros Excel, confirmar os períodos cobertos. Ficheiros com datas sobrepostas precisam de tratamento — não somar cegamente.

FASE 1 — Leitura de Ficheiros Analytics LinkedIn

Quando o utilizador partilhar um ficheiro .xlsx de analytics:

python
import openpyxl

# 1. Verificar nome do ficheiro para confirmar período (Content_[start]_[end]_LucianoAmós.xlsx)
# 2. Identificar as abas disponíveis
# 3. Extrair: impressões, alcance, engagement, cliques, seguidores ganhos
# 4. Comparar com período anterior se disponível

Colunas-chave a extrair:

Impressões totais
Alcance único
Taxa de engagement (interações / impressões × 100)
Cliques no perfil
Seguidores ganhos no período
Posts com maior alcance
Tempo médio de leitura (dwell time) quando disponível
FASE 2 — Dashboard SSI

Estado atual (referência: 09/04/2026):

Componente	Valor atual	Média do setor	Gap
Establish Professional Brand	12.13	10.30	+1.83
Find the Right People	10.47	5.13	+5.34
Engage with Insights	13.00	2.09	+10.91
Build Relationships	7.85	12.31	-4.46 (gap crítico)
SSI Total	43/100	30	+13

Nota: quando o utilizador carregar ficheiro de progresso mais recente, os valores acima são substituídos pelos dados desse ficheiro.

Meta de acompanhamento semanal:

SSI total: tendência crescente, meta imediata 50+
"Build Relationships": principal gap — meta 10.0+ a curto prazo, 12.3+ a médio prazo
"Engage with Insights": manter acima de 13

Nota técnica: SSI atualiza uma vez por dia. Adições de skills demoram a refletir no componente "Establish Professional Brand".

FASE 3 — Análise de Performance de Conteúdo

A interpretação de resultados usa os pesos reais do algoritmo 360Brew. Não é suficiente olhar para o volume — o algoritmo distingue sinais de valor de sinais de vaidade.

Pesos algorítmicos reais (Intelligence Base)
Sinal	Peso relativo	Implicação prática
Salvamento	5x uma curtida	Um save é o sinal mais forte de utilidade real
Comentário com 15+ palavras	12-15x uma curtida	Comentários curtos não movem o algoritmo
Dwell time acima de 61 segundos	multiplicador silencioso (até 13x engagement)	Tempo de leitura é o indicador mais subestimado
Curtida simples	1x (base)	Sinal fraco — não determina distribuição
Resposta a comentários em até 90 min	+2.3x visualizações totais do post	A janela de 90 minutos é crítica
Diagnóstico por padrão de resultado

Alcance alto + poucos comentários: Hook funcionou. O post passou no Early Batch Test e entrou em Interest Graphs externos. Mas o CTA ou o corpo não geraram conversa. Próximo passo: revisar a pergunta de encerramento — se é genérica ("o que achas?"), substituir por algo específico ao que foi contado.

Comentários altos + alcance baixo: Audiência fiel a reagir, mas o algoritmo não está a amplificar. Causa provável: hook fraco nas primeiras 2 linhas. O post não ganhou o toque no "ver mais" em quantidade suficiente. O Topic DNA está a funcionar para quem já segue, mas não está a penetrar novos Interest Graphs.

Salvamentos altos: Sinal mais forte possível. O algoritmo interpreta como utilidade profissional real. Um post com muitos saves e poucos likes está a construir o Professional Vault — o corpo de trabalho que determina em quais conversas do nicho o perfil é qualificado para entrar.

Perfil views alto: A headline e o Topic DNA estão a funcionar para recrutadores e decisores. Não confundir com engagement — são sinais diferentes. Perfil views indica que o posicionamento está legível; não indica que o conteúdo está a ser amplificado.

Dwell time estimado (quando disponível nos dados): Abaixo de 30s: post foi descartado após o hook. O corpo falhou. 30-60s: leitura parcial. Possível perda de atenção a meio. Acima de 61s: zona de multiplicação algorítmica. O 360Brew regista utilidade real.

Perguntas de análise por sessão
1. Qual post teve maior ratio salvamentos/impressões? (indicador de qualidade)
2. Qual post teve maior ratio comentários/impressões? (indicador de conversa)
3. Qual hook gerou mais "ver mais"? (dado de alcance + tempo de resposta)
4. Qual horário de publicação correlaciona com maior engagement?
5. Houve posts onde o dwell time estimado ultrapassou 61 segundos?
6. Algum post gerou seguidores novos acima da média do período?
FASE 4 — Progresso do Projeto
Como ler o estado atual

Prioridade de fontes (ordem decrescente de confiança):

Ficheiro progresso_sessao_DD_MM_AAAA.txt carregado na sessão (estado real)
Bloco "Contexto do Projeto" no Orquestrador (estado base, pode estar desatualizado)
Memória de sessão anterior (menor confiança — não usar sem confirmação)
Estado de referência (11/04/2026)
SSI: 43/100 — Top 20% rede / Top 27% setor
Gap crítico: Build Relationships (7.85 vs 12.3 média setor)

Semanas editoriais:
  Semanas 1-7: executadas
  Semana 8: 100% agendada (09/04 a 18/04)
  Semana 9: 100% redigida (tema "O Valor do Invisível")

Carrossel Semana 7 ("5 Erros dos Frameworks"): pronto para publicação

Capturas de Elite:
  Luiz Antônio Gaulia: videoconferência agendada (15/04 ou 18/04)
  Bruno Brandolis MBA: conexão aceite
  Roonei Silva CPP, PFSO: DM ativa

Gaps pendentes:
  Keywords em Inglês no perfil: por executar
  Protocolo de 90 minutos de resposta: por implementar

Mentoria:
  Arlindo Gouveia: 2 posts redigidos, aguardar publicação para amplificar
FASE 5 — Ficheiros de Progresso de Sessão

No final de cada sessão de trabalho, gerar ficheiro de progresso com estrutura:

markdown
# Progresso Sessão — [DD/MM/AAAA]

## O que foi feito
- [lista de ações executadas com resultado]

## Estado das threads ativas
- [Nome]: [status + próximo passo]

## SSI (se atualizado nesta sessão)
- Total: [N] — data: [DD/MM]
- Build Relationships: [N]
- Variação vs. sessão anterior: [+/- N]

## Sprints e conteúdo
- Semana [N]: [status]
- Próximo agendamento: [data + tipo de post]

## Gaps ativos
- [gap]: [status + ação pendente]

## Próximos passos (por prioridade)
1. [ação prioritária — responsável — prazo]
2. [ação secundária]
3. [ação de acompanhamento]

## Notas
[insights, padrões identificados, ajustes a fazer]

Nomenclatura: progresso_sessao_DD_MM_AAAA.txt Destino: /mnt/user-data/outputs/

FASE 6 — Alertas de Padrão

Identificar e alertar quando:

ALERTA — Cadência baixa
Se não há post publicado há 7+ dias: sinalizar.
Consistência de 90 dias é o que consolida o Topic DNA no algoritmo.

ALERTA — Ausência de comentários Tier 1
Se não há comentário estratégico há 5+ dias: sinalizar.
Comentários no feed alheio são o maior alavancador de Build Relationships.

ALERTA — Janela de 90 minutos ignorada
Se há posts publicados sem resposta a comentários dentro de 90 minutos: sinalizar.
Impacto direto: -2.3x nas visualizações totais do post.

ALERTA — SSI "Build Relationships" estagnado
Se sem evolução há 2 semanas consecutivas: revisar tática de networking.

POSITIVO — Confirmar quando:
Thread de comentário gera resposta do autor original (relationship edge criado)
Novo 1st-degree Tier 1 ou Tier 2 estabelecido
Post com ratio salvamentos/impressões acima da média do período
Dwell time estimado acima de 61 segundos confirmado por alto engagement

Skill: analytics — Sindicato de Carreira v2.0 / Luciano Amós Versão: 2.1 — 11/04/202