# PRD — Ghost Profile LinkedIn

**Versão:** 2.0 — substitui a v1.1 (que descrevia o produto errado)
**Documento complementar:** `ghost-profile-linkedin-plr-agent-loop-v2.md`

## 1. Visão do produto

O Ghost Profile LinkedIn transforma a skill pessoal de ghostwriting do Luciano num produto: um motor que analisa o perfil atual do utilizador, compreende os seus objetivos, e desenvolve presença no LinkedIn por ele, com auditoria, calendário editorial, geração de conteúdo estruturado e gestão de contactos.

Serve qualquer nível profissional, de quem está a começar carreira até liderança de topo. O motor de geração é único; o que muda por conta é a configuração de voz, público, histórias e sensibilidade de dados.

## 2. Problema a resolver

O perfil está vazio ou desatualizado e a pessoa não se sente confortável em partilhá-lo assim, mas também não tem tempo, paciência ou vontade de o rever sozinha.

## 3. Proposta de valor

Analisar o perfil atual, compreender os objetivos do utilizador e desenvolver o LinkedIn por ele, entregando um perfil sólido e estratégico de forma rápida e sem complicações. Dirigido a quem lidera empresas e equipas, participa em eventos e conferências, faz networking de alto nível, representa marcas, ou simplesmente precisa de mais autoridade e credibilidade no digital, mas também a quem está a construir essa autoridade do zero.

## 4. Personas

- **P1 — Início de carreira.** Quer visibilidade para crescer ou mudar de área. Tom próximo, histórias de aprendizagem. Maior sensibilidade em não expor o empregador atual.
- **P2 — Gestor de nível médio.** Já tem histórias de decisão e equipa. Conteúdo sobre liderança prática. Volume de publicação mais alto, marca ainda em construção.
- **P3 — Diretor / especialista sénior.** Quer ser referência técnica ou de liderança. Opinião forte, número, caso real, CTA que gera conversa entre pares.
- **P4 — C-level / fundador / representante de marca.** Pouco tempo, mais risco reputacional. Precisa de entrega em bloco (auditoria + calendário + rascunhos) com aprovação rápida, não revisão item a item.
- **P5 — Porta-voz institucional.** Publica em nome próprio com responsabilidade de marca. Camada extra de redação de dados sensíveis e, possivelmente, aprovação por terceiro antes de considerar o conteúdo pronto.

## 5. Objetivos

### Objetivos do produto
- Entregar um primeiro rascunho de auditoria e conteúdo ainda na primeira sessão do utilizador.
- Manter voz, histórias, keywords e regras de redação como configuração por conta, nunca hardcoded.
- Garantir que nenhum conteúdo chega ao utilizador como "pronto" sem passar por um gate de validação automática.
- Nunca publicar ou agir no LinkedIn sem aprovação explícita do utilizador.

### Objetivos do primeiro lançamento
- Windows como plataforma inicial (herdado do PLR técnico).
- Onboarding de sessão única: voz, uma regra de redação e uma história bastam para gerar o primeiro rascunho.
- Português como idioma inicial, com preparação para inglês.

## 6. Fora de escopo

- Scraping ou automação de browser no LinkedIn; só API autorizada.
- Publicação automática sem aprovação do utilizador.
- Multiutilizador dentro de uma conta (P5 pode precisar de um segundo aprovador, mas isso é revisão, não conta partilhada).

## 7. Jornadas principais

### Jornada 1 — Primeira sessão
1. Utilizador define objetivos, uma regra de redação e pelo menos uma história.
2. Sistema gera auditoria do perfil atual.
3. Sistema apresenta um primeiro rascunho de conteúdo, já validado pelo gate.
4. Utilizador edita ou aprova.

### Jornada 2 — Ciclo semanal de conteúdo
1. Sistema verifica a semana ativa do calendário editorial.
2. Utilizador ou sistema propõe tema.
3. Motor gera hook, estrutura em três atos, SEO e CTA.
4. Gate de validação corre antes de mostrar como pronto.
5. Utilizador aprova e agenda ou publica manualmente.

### Jornada 3 — Entrega em bloco (persona C-level)
1. Sistema produz auditoria + calendário das próximas semanas + rascunhos de conteúdo de uma vez.
2. Utilizador revê em bloco, não post a post.
3. Aprovação única libera o pacote para agendamento.

### Jornada 4 — Gestão do banco de histórias
1. Utilizador adiciona uma história com contexto, facto e categoria de uso.
2. Sistema regista uso ao longo do tempo e sugere histórias menos usadas primeiro.

## 8. Funcionalidades priorizadas

| Funcionalidade | Prioridade | MVP |
|---|---:|---:|
| Auditoria de perfil | P0 | Sim |
| Onboarding de voz, redação e história | P0 | Sim |
| Geração de conteúdo com gate de validação | P0 | Sim |
| Calendário editorial | P0 | Sim |
| Banco de histórias e métricas | P0 | Sim |
| Perfil de voz configurável | P0 | Sim |
| Regras de redação de dados sensíveis | P0 | Sim |
| Keywords/SEO por conta | P1 | Sim |
| CRM de contactos | P1 | Sim |
| Entrega em bloco (modo concierge) | P1 | Sim |
| Biblioteca de referência (upload de guias) | P1 | Sim, versão simples |
| Integração LinkedIn autorizada | P2 | Fase seguinte |
| Aprovação por terceiro (persona P5) | P2 | Fase seguinte |

## 9. Requisitos funcionais

- **RF-01:** o sistema exige autenticação antes de mostrar qualquer dado.
- **RF-02:** dados de história, redação e keywords são isolados por conta.
- **RF-03:** nenhum conteúdo é apresentado como pronto sem passar pelo gate de validação.
- **RF-04:** o sistema faz no máximo uma pergunta de esclarecimento antes de gerar, quando o tema não estiver claro.
- **RF-05:** toda ação de publicação exige confirmação explícita do utilizador.
- **RF-06:** o sistema regista uso de cada história para evitar repetição.
- **RF-07:** trocar voz, público ou volume de uma conta não exige alteração de código.

## 10. Requisitos não funcionais

- RLS ativa em todas as tabelas, com teste positivo e negativo.
- Cifra em repouso do cache local (histórias e rascunhos são dados sensíveis).
- Nenhum endpoint de IA sem autenticação e quota.
- Abertura inicial inferior a três segundos.

## 11. Métricas de sucesso

- Tempo entre onboarding e primeiro rascunho aprovado.
- Percentagem de conteúdo aprovado sem edição vs. editado vs. rejeitado.
- Taxa de reutilização de histórias por conta ao longo do tempo.
- Percentagem de contas com regra de redação ativa.

## 12. Concorrência e diferenciação

| Produto | Força | Oportunidade do Ghost Profile |
|---|---|---|
| AuthoredUp | Editor dedicado, preview, calendário | Voz e redação configuráveis por conta, onboarding em sessão única |
| Taplio | IA integrada ao fluxo | Modo concierge para quem não tem tempo de rever post a post |
| Buffer | Simplicidade multicanal | Especialização em marca pessoal e gate de validação de conteúdo |

## 13. Critérios de aceitação do MVP

- Onboarding de sessão única termina com um rascunho gerado e validado.
- Conteúdo que falha o gate nunca chega ao utilizador como pronto.
- Duas contas nunca veem dados uma da outra, mesmo com temas parecidos.
- Publicação sempre exige confirmação explícita.

## 14. Riscos e decisões pendentes

- ~~Definir se o modo concierge (Jornada 3) é o padrão para todas as personas ou só para P4.~~ **Decidido a 2026-09-15:** o Concierge (chat + entrega em bloco) é **padrão para todas as personas**; não há gating por persona. A entrega em bloco continua a ser o caminho prioritário de P4 (PRD §8).
- ~~Chat conversacional entra na spec oficial?~~ **Decidido a 2026-09-15:** entra, **como demo pendente de CONC-01** — o critério canónico de "pronto" do chat é: estado vazio real, zero claims falsos, e ações locais que funcionam com o motor determinístico (calendário com conteúdo, Architect, variações de hook). As respostas conversacionais só passam a "funcionalidade" quando o `ai-gateway` for ligado (CONC-01).
- ~~Créditos de IA no pacote concierge?~~ **Decidido a 2026-09-15:** quando CONC-01 ligar o motor, o pacote consome **1 crédito por geração** (mesmo padrão das outras operações do gateway).
- Comportamento canónico de entrada na página: **gerar ao abrir o separador "Pacote em Bloco"**, não ao entrar na página (decisão 2026-09-15; guia-de-testes §8 atualizado em conformidade).
- Confirmar limite de tamanho da biblioteca de referência no MVP.
- Definir se P5 precisa de um segundo aprovador já no MVP ou só na fase seguinte.

## 15. Próximos passos

Seguir o PLR (`ghost-profile-linkedin-plr-agent-loop-v2.md`) para execução técnica.
